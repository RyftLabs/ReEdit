import type { ComponentType } from 'react'
import BackgroundRemover from './BackgroundRemover'
import BlurRedact from './BlurRedact'
import GifMaker from './GifMaker'
import GifResize from './GifResize'
import GifSpeed from './GifSpeed'
import GifSplitter from './GifSplitter'
import ImageCompress from './ImageCompress'
import ImageConvert from './ImageConvert'
import ImageCrop from './ImageCrop'
import ImageFrame from './ImageFrame'
import ImageResize from './ImageResize'
import ImageRotate from './ImageRotate'
import ImageToPdf from './ImageToPdf'
import ImageUpscale from './ImageUpscale'
import Meme from './Meme'
import Palette from './Palette'
import PhotoEnhancer from './PhotoEnhancer'
import PhotoFilters from './PhotoFilters'
import ScreenRecorder from './ScreenRecorder'
import VideoAudio from './VideoAudio'
import VideoCompress from './VideoCompress'
import VideoFrames from './VideoFrames'
import VideoResize from './VideoResize'
import VideoSpeed from './VideoSpeed'
import VideoToGif from './VideoToGif'
import VideoTrim from './VideoTrim'
import Watermark from './Watermark'

export const TOOL_COMPONENTS: Record<string, ComponentType> = {
  'background-remover': BackgroundRemover,
  'image-resize': ImageResize,
  'image-crop': ImageCrop,
  'image-compress': ImageCompress,
  'image-convert': ImageConvert,
  'photo-enhancer': PhotoEnhancer,
  'photo-filters': PhotoFilters,
  'image-upscale': ImageUpscale,
  'blur-redact': BlurRedact,
  watermark: Watermark,
  'image-to-pdf': ImageToPdf,
  palette: Palette,
  'image-frame': ImageFrame,
  'image-rotate': ImageRotate,
  meme: Meme,
  'video-trim': VideoTrim,
  'video-to-gif': VideoToGif,
  'video-compress': VideoCompress,
  'video-resize': VideoResize,
  'video-audio': VideoAudio,
  'video-speed': VideoSpeed,
  'video-frames': VideoFrames,
  'screen-recorder': ScreenRecorder,
  'gif-maker': GifMaker,
  'gif-resize': GifResize,
  'gif-splitter': GifSplitter,
  'gif-speed': GifSpeed,
}
