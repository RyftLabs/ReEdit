import type { IconName } from '../ui/kit'

export type ToolCategory = 'Photo' | 'Video' | 'GIF'

export type ToolMeta = {
  id: string
  name: string
  blurb: string
  category: ToolCategory
  icon: IconName
  tags: string[]
  /** short label shown on the card */
  meta: string
  featured?: boolean
}

/**
 * The ReEdit suite. Every tool is a local pipeline: files are decoded,
 * processed and encoded inside this tab and never leave the device.
 */
export const TOOLS: ToolMeta[] = [
  // ── photo ────────────────────────────────────────────────────────────────
  {
    id: 'background-remover',
    name: 'Background Remover',
    blurb: 'Cut a subject out of any photo, keep the alpha, and drop in a colour, gradient or blur.',
    category: 'Photo',
    icon: 'wand',
    tags: ['transparent png', 'cutout', 'product photo', 'portrait', 'alpha', 'remove bg'],
    meta: 'Alpha PNG',
    featured: true,
  },
  {
    id: 'image-resize',
    name: 'Image Resizer',
    blurb: 'Exact pixels, percentages or social presets — with a live file-size estimate.',
    category: 'Photo',
    icon: 'resize',
    tags: ['resize', 'scale', 'dimensions', 'instagram', 'youtube', 'thumbnail'],
    meta: 'px · % · social',
    featured: true,
  },
  {
    id: 'image-crop',
    name: 'Crop & Straighten',
    blurb: 'Freeform crop, ratio presets, rotate and straighten without losing quality.',
    category: 'Photo',
    icon: 'crop',
    tags: ['crop', 'straighten', 'rotate', 'aspect ratio', 'square'],
    meta: 'Ratios · rotate',
    featured: true,
  },
  {
    id: 'image-compress',
    name: 'Image Compressor',
    blurb: 'Hit a target file size by quality or by KB, with a real before/after comparison.',
    category: 'Photo',
    icon: 'compress',
    tags: ['compress', 'file size', 'optimize', 'kb', 'webp', 'jpeg'],
    meta: 'Quality · KB',
  },
  {
    id: 'image-convert',
    name: 'Format Converter',
    blurb: 'Move between JPEG, PNG, WebP and AVIF with transparency and quality control.',
    category: 'Photo',
    icon: 'convert',
    tags: ['convert', 'png to jpg', 'webp', 'avif', 'format'],
    meta: 'PNG · JPG · WebP · AVIF',
  },
  {
    id: 'photo-enhancer',
    name: 'Photo Enhancer',
    blurb: 'One-pass auto grade plus light, colour, clarity and vignette controls you can dial in.',
    category: 'Photo',
    icon: 'sun',
    tags: ['enhance', 'brightness', 'contrast', 'edit photo', 'auto'],
    meta: 'Auto + manual',
    featured: true,
  },
  {
    id: 'photo-filters',
    name: 'Filter Studio',
    blurb: 'Seventeen cinematic looks with intensity control, grain and vignette.',
    category: 'Photo',
    icon: 'palette',
    tags: ['filters', 'presets', 'cinematic', 'black and white', 'vintage', 'lut'],
    meta: '17 looks',
  },
  {
    id: 'image-upscale',
    name: 'Image Upscaler',
    blurb: 'Enlarge 2×, 3× or 4× with edge-aware resampling and a sharpening pass.',
    category: 'Photo',
    icon: 'expand',
    tags: ['upscale', 'enlarge', 'sharpen', 'resolution', '2x', '4x'],
    meta: '2× · 3× · 4×',
  },
  {
    id: 'blur-redact',
    name: 'Blur & Redact',
    blurb: 'Hide faces, plates and text with soft blur or pixel blocks — brush or rectangle.',
    category: 'Photo',
    icon: 'blur',
    tags: ['blur', 'pixelate', 'censor', 'privacy', 'redact', 'face'],
    meta: 'Brush · boxes',
  },
  {
    id: 'watermark',
    name: 'Watermark Studio',
    blurb: 'Stamp text or a logo with position, opacity, rotation and tiled patterns.',
    category: 'Photo',
    icon: 'watermark',
    tags: ['watermark', 'logo', 'copyright', 'text', 'brand'],
    meta: 'Text · logo',
  },
  {
    id: 'image-to-pdf',
    name: 'Images to PDF',
    blurb: 'Combine pages in order, set page size and margins, then download one PDF.',
    category: 'Photo',
    icon: 'pdf',
    tags: ['pdf', 'scan', 'document', 'pages', 'combine'],
    meta: 'A4 · Letter · auto',
  },
  {
    id: 'palette',
    name: 'Colour Palette',
    blurb: 'Pull a usable palette from any image with hex codes and exportable swatches.',
    category: 'Photo',
    icon: 'droplet',
    tags: ['palette', 'colors', 'hex', 'design', 'swatches'],
    meta: '5 colours',
  },
  {
    id: 'image-frame',
    name: 'Frame & Corners',
    blurb: 'Rounded corners, borders, padding and soft shadows for app-store-ready assets.',
    category: 'Photo',
    icon: 'square',
    tags: ['rounded corners', 'border', 'frame', 'padding', 'icon'],
    meta: 'Radius · border',
  },
  {
    id: 'image-rotate',
    name: 'Rotate & Flip',
    blurb: 'Quarter turns, free rotation, mirror and EXIF-free export.',
    category: 'Photo',
    icon: 'rotate',
    tags: ['rotate', 'flip', 'mirror', 'straighten'],
    meta: '90° · free',
  },
  {
    id: 'meme',
    name: 'Meme Maker',
    blurb: 'Top and bottom captions in classic meme type, with stroke and sizing controls.',
    category: 'Photo',
    icon: 'sticker',
    tags: ['meme', 'caption', 'text', 'funny', 'quote'],
    meta: 'Caption',
  },

  // ── video ────────────────────────────────────────────────────────────────
  {
    id: 'video-trim',
    name: 'Video Trimmer',
    blurb: 'Frame-accurate in and out points, then re-encode only the part you want.',
    category: 'Video',
    icon: 'scissors',
    tags: ['trim', 'cut', 'clip', 'shorten', 'mp4'],
    meta: 'In · out',
    featured: true,
  },
  {
    id: 'video-to-gif',
    name: 'Video to GIF',
    blurb: 'Pick a range, set fps and width, add dithering — get a clean looping GIF.',
    category: 'Video',
    icon: 'gif',
    tags: ['gif', 'loop', 'convert', 'meme', 'preview'],
    meta: 'Loop · dither',
    featured: true,
  },
  {
    id: 'video-compress',
    name: 'Video Compressor',
    blurb: 'Trade resolution and bitrate for size, with a live estimate before you export.',
    category: 'Video',
    icon: 'compress',
    tags: ['compress', 'smaller', 'bitrate', 'mb', 'whatsapp'],
    meta: 'Bitrate',
  },
  {
    id: 'video-resize',
    name: 'Video Resizer',
    blurb: 'Scale to 1080p, 720p or a custom size and crop to any social aspect.',
    category: 'Video',
    icon: 'resize',
    tags: ['resize', 'scale', 'vertical', 'crop', '1080p'],
    meta: 'Scale · crop',
  },
  {
    id: 'video-audio',
    name: 'Mute & Extract Audio',
    blurb: 'Strip a soundtrack or pull the audio out as a WAV file you can keep.',
    category: 'Video',
    icon: 'volumeOff',
    tags: ['mute', 'audio', 'extract', 'wav', 'sound'],
    meta: 'Mute · WAV',
  },
  {
    id: 'video-speed',
    name: 'Speed Changer',
    blurb: 'Slow motion or timelapse from 0.25× to 4×, audio pitch preserved.',
    category: 'Video',
    icon: 'speed',
    tags: ['speed', 'slow motion', 'timelapse', 'fast', 'slow'],
    meta: '0.25× – 4×',
  },
  {
    id: 'video-frames',
    name: 'Frame Grabber',
    blurb: 'Grab stills at intervals or export every frame as a numbered ZIP.',
    category: 'Video',
    icon: 'frames',
    tags: ['frames', 'still', 'thumbnail', 'png', 'extract'],
    meta: 'PNG · ZIP',
  },
  {
    id: 'screen-recorder',
    name: 'Screen Recorder',
    blurb: 'Record a screen, tab or window with microphone — no install, no upload.',
    category: 'Video',
    icon: 'record',
    tags: ['record', 'screen', 'capture', 'webcam', 'mic'],
    meta: 'Screen · mic',
  },

  // ── gif ──────────────────────────────────────────────────────────────────
  {
    id: 'gif-maker',
    name: 'GIF Maker',
    blurb: 'Turn a handful of images into an animated GIF with custom timing and dithering.',
    category: 'GIF',
    icon: 'gif',
    tags: ['gif', 'animation', 'images', 'slideshow'],
    meta: 'Images → GIF',
    featured: true,
  },
  {
    id: 'gif-resize',
    name: 'GIF Resizer',
    blurb: 'Resize and shrink a GIF while keeping the timing and transparency.',
    category: 'GIF',
    icon: 'resize',
    tags: ['gif', 'resize', 'compress', 'optimize'],
    meta: 'Resize · colour',
  },
  {
    id: 'gif-splitter',
    name: 'GIF Splitter',
    blurb: 'Explode every frame to PNG, or download the whole set as one ZIP.',
    category: 'GIF',
    icon: 'grid',
    tags: ['gif', 'frames', 'extract', 'png', 'zip'],
    meta: 'Frames → PNG',
  },
  {
    id: 'gif-speed',
    name: 'GIF Speed & Reverse',
    blurb: 'Retime an animated GIF, reverse it or make it loop in a ping-pong.',
    category: 'GIF',
    icon: 'speed',
    tags: ['gif', 'speed', 'reverse', 'loop', 'boomerang'],
    meta: 'Speed · loop',
  },
]

export const TOOL_CATEGORIES: { id: 'All' | ToolCategory; label: string; hint: string }[] = [
  { id: 'All', label: 'All tools', hint: `${TOOLS.length} local utilities` },
  { id: 'Photo', label: 'Photo', hint: 'Fifteen image utilities' },
  { id: 'Video', label: 'Video', hint: 'Eight video utilities' },
  { id: 'GIF', label: 'GIF', hint: 'Four animation utilities' },
]

export const getTool = (id: string) => TOOLS.find((t) => t.id === id)

export const FEATURED_TOOLS = TOOLS.filter((t) => t.featured)

export const searchTools = (query: string, category: 'All' | ToolCategory) => {
  const q = query.trim().toLowerCase()
  return TOOLS.filter((t) => {
    if (category !== 'All' && t.category !== category) return false
    if (!q) return true
    return (
      t.name.toLowerCase().includes(q) ||
      t.blurb.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.tags.some((tag) => tag.includes(q))
    )
  })
}

export const EDITOR_FEATURES = [
  {
    icon: 'layers' as IconName,
    title: 'Multi-track timeline',
    body: 'Video, overlay, text and audio tracks with drag-free trimming, splitting and magnetic snapping.',
  },
  {
    icon: 'transition' as IconName,
    title: '47 transitions',
    body: 'Crossfades, whip pans, glitches, iris wipes and mosaic dissolves — each with adjustable duration.',
  },
  {
    icon: 'palette' as IconName,
    title: '38 cinematic looks',
    body: 'Grade every clip with teal & amber, film stocks, VHS and mono, plus grain and vignette.',
  },
  {
    icon: 'crop' as IconName,
    title: 'Crop, scale, reframe',
    body: 'Per-clip crop, position, scale and rotation with a live canvas for every aspect ratio.',
  },
  {
    icon: 'type' as IconName,
    title: 'Animated titles',
    body: 'Caption, lower-third and kinetic presets with fonts, tracking, shadows and reveals.',
  },
  {
    icon: 'bolt' as IconName,
    title: 'Local export',
    body: 'Render MP4 or WebM, or GIF, straight from the tab at up to 4K. Nothing is uploaded.',
  },
]

export const PRIVACY_POINTS = [
  { icon: 'shield' as IconName, title: 'Files stay on this device', body: 'Decoding, effects and encoding all run in your tab. No uploads, no accounts, no queues.' },
  { icon: 'bolt' as IconName, title: 'No watermarks, no credits', body: 'The tools and the editor are free to use, with clean exports every time.' },
  { icon: 'cpu' as IconName, title: 'Built on browser hardware', body: 'WebAudio, Canvas and MediaRecorder do the heavy lifting, accelerated by your own machine.' },
]
