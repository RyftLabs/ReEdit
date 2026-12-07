/* Audio helpers: decode, trim, mix and write WAV — all in memory. */

export const wavFromChannels = (
  channels: Float32Array[],
  sampleRate: number,
  bitDepth: 16 | 24 = 16,
): Blob => {
  const numCh = Math.max(1, channels.length)
  const len = channels[0]?.length ?? 0
  const bytesPerSample = bitDepth / 8
  const blockAlign = numCh * bytesPerSample
  const dataSize = len * blockAlign
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numCh, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bitDepth, true)
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let i = 0; i < len; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch]?.[i] ?? 0))
      if (bitDepth === 16) {
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
        offset += 2
      } else {
        const v = Math.round(sample < 0 ? sample * 0x800000 : sample * 0x7fffff)
        view.setUint8(offset, v & 255)
        view.setUint8(offset + 1, (v >> 8) & 255)
        view.setUint8(offset + 2, (v >> 16) & 255)
        offset += 3
      }
    }
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, 1, 48000)
  const arr = await blob.arrayBuffer()
  return ctx.decodeAudioData(arr)
}

export function sliceAudioBuffer(buffer: AudioBuffer, start: number, end: number): AudioBuffer {
  const sr = buffer.sampleRate
  const from = Math.max(0, Math.floor(start * sr))
  const to = Math.min(buffer.length, Math.ceil(end * sr))
  const len = Math.max(1, to - from)
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, len, sr)
  const out = ctx.createBuffer(buffer.numberOfChannels, len, sr)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    out.copyToChannel(buffer.getChannelData(ch).slice(from, to), ch)
  }
  return out
}

/** Peak envelope for drawing audio waveforms. */
export function peaksFromBuffer(buffer: AudioBuffer, buckets = 220): number[] {
  const data = buffer.getChannelData(0)
  const step = Math.max(1, Math.floor(data.length / buckets))
  const peaks: number[] = []
  for (let i = 0; i < buckets; i++) {
    let max = 0
    const start = i * step
    for (let j = 0; j < step; j += 8) {
      const v = Math.abs(data[start + j] ?? 0)
      if (v > max) max = v
    }
    peaks.push(max)
  }
  const loudest = Math.max(0.08, ...peaks)
  return peaks.map((p) => p / loudest)
}

/**
 * A tiny WebAudio mixer used by the recorder. Each media element is routed
 * once through its own gain node, which lets us mute a clip without touching
 * its playback, and mix everything into one recordable track.
 */
export class AudioRouter {
  ctx: AudioContext
  destination: MediaStreamAudioDestinationNode
  private gains = new WeakMap<HTMLMediaElement, GainNode>()
  private sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>()
  private master: GainNode

  constructor() {
    const Ctor: typeof AudioContext =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    this.ctx = new Ctor({ latencyHint: 'playback' })
    this.destination = this.ctx.createMediaStreamDestination()
    this.master = this.ctx.createGain()
    this.master.connect(this.ctx.destination)
    this.master.connect(this.destination)
  }

  resume() {
    return this.ctx.resume()
  }

  attachStream(stream: MediaStream, volume = 1): GainNode {
    const source = this.ctx.createMediaStreamSource(stream)
    const gain = this.ctx.createGain()
    gain.gain.value = volume
    source.connect(gain)
    gain.connect(this.master)
    return gain
  }

  attach(el: HTMLMediaElement): GainNode {
    let gain = this.gains.get(el)
    if (!gain) {
      const source = this.ctx.createMediaElementSource(el)
      gain = this.ctx.createGain()
      source.connect(gain)
      gain.connect(this.master)
      this.gains.set(el, gain)
      this.sources.set(el, source)
    }
    return gain
  }

  setVolume(el: HTMLMediaElement, volume: number, muted = false) {
    const gain = this.attach(el)
    gain.gain.value = muted ? 0 : Math.max(0, Math.min(2, volume))
  }

  track() {
    return this.destination.stream.getAudioTracks()[0]
  }

  async close() {
    try {
      await this.ctx.close()
    } catch {
      /* already closed */
    }
  }
}

/** Mix an AudioBuffer timeline offline into a single buffer. */
export async function mixOffline(
  duration: number,
  sampleRate: number,
  clips: { buffer: AudioBuffer; start: number; offset: number; duration: number; gain: number; speed?: number }[],
  channels = 2,
): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(channels, Math.max(1, Math.ceil(duration * sampleRate)), sampleRate)
  for (const clip of clips) {
    if (clip.duration <= 0) continue
    const src = ctx.createBufferSource()
    src.buffer = clip.buffer
    src.playbackRate.value = Math.max(0.0625, Math.min(16, clip.speed ?? 1))
    const gain = ctx.createGain()
    gain.gain.value = clip.gain
    src.connect(gain).connect(ctx.destination)
    // The third argument is measured in source-buffer time; playbackRate
    // compresses it so the clip occupies `duration` on the timeline.
    src.start(clip.start, clip.offset, clip.duration * Math.max(0.0625, Math.min(16, clip.speed ?? 1)))
  }
  return ctx.startRendering()
}
