import { imageCacheDir, pruneImageCache } from '../images/cache'
import { defineJob } from './runner'

/** Keeps the image cache under its 500 MB cap by dropping the least recently used files. */
export const imageCachePrune = defineJob({
  name: 'image-cache-prune',
  cron: '40 4 * * *',
  run: () => pruneImageCache(imageCacheDir()),
})
