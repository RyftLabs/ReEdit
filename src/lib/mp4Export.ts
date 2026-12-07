/* H.264 + AAC MP4 encoding through WebCodecs.
   MediaRecorder's MP4 muxer writes a bogus track duration (about 3.36s) into
   the file header, so long cuts truncate in many players. WebCodecs gives us
   the frames and timestamps directly, and mp4-muxer writes a regular MP4 with
   a truthful duration. */

import { ArrayBufferTarget, Muxer } from 'mp4-muxer'

export type Mp4RecordOptions = {
  canvas: HTMLCanvasElement
  fps: number
  bitrate: number
  /** seconds of timeline to encode */
  duration: number
  draw: (time: number) => void
  /** mixed, timeline-length audio; omitted for silent exports */
  audio?: AudioBuffer | null
  audioBitrate?: number
  onProgress?: (progress: number) => void
  signal?: AbortSignal
}

export type Mp4RecordResult = {
  blob: Blob
  audioIncluded: boolean
}

const AVC_CODECS = ['avc1.640033', 'avc1.640028', 'avc1.4d401f', 'avc1.42001f']

export function canEncodeMp4(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof AudioData !== 'undefined'
  )
}

function abortError() {
  return new DOMException('Export cancelled', 'AbortError')
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

async function pickAvcConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): Promise<VideoEncoderConfig> {
  for (const codec of AVC_CODECS) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: Math.round(bitrate),
      framerate: Math.max(1, Math.min(60, fps)),
      latencyMode: 'quality',
      avc: { format: 'avc' },
    }
    try {
      const support = await VideoEncoder.isConfigSupported(config)
      if (support.supported) return config
    } catch {
      /* try the next level/profile */
    }
  }
  throw new Error('This browser cannot encode H.264 video for MP4.')
}

type AudioChoice = { config: AudioEncoderConfig; codec: 'aac' | 'opus' }

/** Chrome can advertise AAC while its encoder throws on the first real
 *  chunk. Probe with a quiet 10 ms frame before committing the export. */
async function probeAudioEncoder(config: AudioEncoderConfig): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false
  let failure = false
  let encoder: AudioEncoder | null = null
  try {
    encoder = new AudioEncoder({
      output: () => undefined,
      error: () => {
        failure = true
      },
    })
    encoder.configure(config)
    const frames = 480
    const channels = config.numberOfChannels
    const data = new Float32Array(frames * channels)
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate: config.sampleRate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: 0,
      data,
    })
    encoder.encode(audioData)
    audioData.close()
    await encoder.flush()
    return !failure
  } catch {
    return false
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close()
  }
}

async function audioConfigFor(buffer: AudioBuffer, bitrate: number): Promise<AudioChoice | null> {
  if (typeof AudioEncoder === 'undefined') return null
  const channels = Math.min(2, buffer.numberOfChannels)
  const aac: AudioEncoderConfig = {
    codec: 'mp4a.40.2',
    sampleRate: buffer.sampleRate,
    numberOfChannels: channels,
    bitrate: Math.round(bitrate),
  }
  try {
    const support = await AudioEncoder.isConfigSupported(aac)
    if (support.supported && (await probeAudioEncoder(aac))) return { config: aac, codec: 'aac' }
  } catch {
    /* fall through to Opus */
  }
  const opus: AudioEncoderConfig = {
    codec: 'opus',
    sampleRate: buffer.sampleRate,
    numberOfChannels: channels,
    bitrate: Math.round(bitrate),
  }
  try {
    const support = await AudioEncoder.isConfigSupported(opus)
    if (support.supported && (await probeAudioEncoder(opus))) return { config: opus, codec: 'opus' }
  } catch {
    /* export without audio */
  }
  return null
}

async function addAudioTrack(
  muxer: Muxer<ArrayBufferTarget>,
  buffer: AudioBuffer,
  config: AudioEncoderConfig,
): Promise<void> {
  let failure: Error | null = null
  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => {
      failure = err instanceof Error ? err : new Error(String(err))
    },
  })
  encoder.configure(config)
  const channels = Math.min(2, buffer.numberOfChannels)
  const chunkFrames = 4800
  try {
    for (let start = 0; start < buffer.length; start += chunkFrames) {
      if (failure) throw failure
      const frames = Math.min(chunkFrames, buffer.length - start)
      const data = new Float32Array(frames * channels)
      for (let ch = 0; ch < channels; ch++) {
        data.set(buffer.getChannelData(ch).subarray(start, start + frames), ch * frames)
      }
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: buffer.sampleRate,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: Math.round((start / buffer.sampleRate) * 1_000_000),
        data,
      })
      encoder.encode(audioData)
      audioData.close()
      if (encoder.encodeQueueSize > 24) {
        await new Promise<void>((resolve) => {
          const wait = () => {
            if (encoder.encodeQueueSize <= 8) resolve()
            else setTimeout(wait, 4)
          }
          wait()
        })
      }
    }
    await encoder.flush()
    if (failure) throw failure
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}

/**
 * Render a canvas sequence at an exact frame cadence, encode H.264 + AAC and
 * mux a regular MP4. The requested duration is the source of truth for the
 * output timeline, not whatever a live muxer thinks the clock did.
 */
export async function recordCanvasMp4({
  canvas,
  fps,
  bitrate,
  duration,
  draw,
  audio,
  audioBitrate = 192_000,
  onProgress,
  signal,
}: Mp4RecordOptions): Promise<Mp4RecordResult> {
  if (!canEncodeMp4()) {
    throw new Error('This browser cannot encode MP4 directly. Try Chrome, Edge or Safari.')
  }
  const width = canvas.width
  const height = canvas.height
  if (!width || !height) throw new Error('The export canvas has no size.')

  const config = await pickAvcConfig(width, height, fps, bitrate)
  const audioChoice = audio && audio.length ? await audioConfigFor(audio, audioBitrate) : null
  const audioIncluded = !!audioChoice

  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: Math.max(1, Math.min(60, Math.round(fps))),
    },
    audio: audioChoice
      ? {
          codec: audioChoice.codec,
          numberOfChannels: audioChoice.config.numberOfChannels ?? 2,
          sampleRate: audioChoice.config.sampleRate ?? 48_000,
        }
      : undefined,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'strict',
  })

  let encoderError: Error | null = null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err))
    },
  })
  encoder.configure(config)

  try {
    if (audioChoice && audio) await addAudioTrack(muxer, audio, audioChoice.config)

    const frameCount = Math.max(1, Math.round(duration * fps))
    const frameDuration = Math.max(1, Math.round(1_000_000 / fps))
    const keyEvery = Math.max(1, Math.round(fps * 2))
    const startedAt = performance.now()

    for (let i = 0; i < frameCount; i++) {
      if (signal?.aborted) throw abortError()
      if (encoderError) throw encoderError

      const due = startedAt + (i * 1000) / fps
      const wait = due - performance.now()
      if (wait > 0) await sleep(wait)
      if (signal?.aborted) throw abortError()

      draw(Math.min(Math.max(0, duration - 1 / fps), i / fps))
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1_000_000) / fps),
        duration: frameDuration,
      })
      encoder.encode(frame, { keyFrame: i % keyEvery === 0 })
      frame.close()
      onProgress?.((i + 1) / frameCount)

      // Do not let a slow encoder build an unbounded frame queue.
      while (encoder.encodeQueueSize > 8) {
        if (encoderError) throw encoderError
        await sleep(4)
      }
    }

    await encoder.flush()
    if (encoderError) throw encoderError
    if (signal?.aborted) throw abortError()
    muxer.finalize()
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), audioIncluded }
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}
