// Prepares recipe photos and manages image storage in the browser or on the server.
import { t } from './i18n.js'
import { account, hosted } from './session.js'

// Only the ID goes in the recipe. Keep the actual files out of localStorage.
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('piece-of-cake-media', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function accessFiles(mode, operation) {
  let db
  try {
    db = await openDatabase()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode)
      const request = operation(tx.objectStore('files'))
      // A file write can fail at commit even after the request succeeds.
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error || request.error)
    })
  } catch (error) {
    if (error?.name === 'QuotaExceededError') {
      throw new Error(t('Storage is full. Try a smaller photo or free up space.',
        'L’espace de stockage est plein. Essayez une photo plus petite ou libérez de l’espace.'), { cause: error })
    }
    throw new Error(t('Could not access recipe photos. Check that this browser allows site storage.',
      'Impossible d’accéder aux photos des recettes. Vérifiez que le navigateur autorise le stockage de données pour ce site.'), { cause: error })
  } finally {
    db?.close()
  }
}

export async function loadMedia(id) {
  if (!id) return undefined
  if (hosted) {
    if (!/^[a-f0-9]{64}$/.test(id)) return
    const result = await account.request('./api/photos/' + id)
    if (result.ok && result.headers.get('content-type') === 'image/jpeg') return result.blob()
    return
  }
  return accessFiles('readonly', files => files.get(id))
}

export async function deleteMedia(id) {
  // Shared photos are immutable. Older server revisions can still refer to one.
  if (hosted) return
  if (id) await accessFiles('readwrite', files => files.delete(id))
}

const photoExtension = /\.(jpe?g|png|gif|webp|avif|heic|heif|bmp)$/i

function loadImage(image, url) {
  return new Promise((resolve, reject) => {
    image.onload = resolve
    image.onerror = reject
    image.src = url
  })
}

async function decodeCover(image, url) {
  await loadImage(image, url)
  const short = Math.min(image.naturalWidth, image.naturalHeight)
  const long = Math.max(image.naturalWidth, image.naturalHeight)
  // Skip small icons, banner-shaped images and very large decoded bitmaps.
  if (!(short >= 160 && long <= short * 4 && long <= 8192 && long * short <= 24_000_000)) return false
  await image.decode()
  return true
}

// Only accept inline raster data from the import service. A missing, broken or
// unsupported cover must never prevent review of the recipe itself.
export async function importCover(data) {
  const limit = 4 * 1024 * 1024
  if (typeof data !== 'string') return
  const header = /^data:image\/(jpeg|png|webp|avif|gif);base64,/i.exec(data)
  if (!header) return
  const payload = data.slice(header[0].length)
  if (payload.length > 4 * Math.ceil(limit / 3) || payload.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(payload)) return

  let url, timer, image
  try {
    const raw = atob(payload)
    if (raw.length > limit) return
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i)
    const format = header[1].toLowerCase()
    const file = new File([bytes], 'cover.' + format, { type: 'image/' + format })
    image = new Image()
    url = URL.createObjectURL(file)
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, 2000) })
    if (await Promise.race([decodeCover(image, url), timeout])) return file
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
    image?.removeAttribute?.('src')
    if (url) URL.revokeObjectURL(url)
  }
}

export async function preparePhoto(file) {
  const image = new Image()
  const canvas = document.createElement('canvas')
  const url = URL.createObjectURL(file)
  try {
    await loadImage(image, url)
    // Use the browser's orientation-aware dimensions for camera photos.
    const ratio = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio))
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/jpeg', 0.86)
    })
  } catch (error) {
    throw new Error(t('This photo could not be opened. Try a JPEG or PNG image.',
      'Impossible d’ouvrir cette photo. Essayez une image JPEG ou PNG.'), { cause: error })
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}

export async function saveMedia(file, type) {
  if (type !== 'image') throw new TypeError(t('Expected an image.', 'Une image est requise.'))
  if (!(file instanceof Blob) || file.size === 0) throw new Error(t('Choose a non-empty file.', 'Choisissez un fichier non vide.'))

  const unknownMime = !file.type || file.type === 'application/octet-stream'
  const matches = unknownMime
    ? photoExtension.test(file.name)
    : file.type.startsWith('image/') && file.type !== 'image/svg+xml'
  if (!matches) throw new Error(t('Choose a photo file.', 'Choisissez un fichier image.'))

  const blob = await preparePhoto(file)
  if (hosted) {
    const response = await account.request('./api/photos', { method: 'POST', body: blob })
    const result = response.ok && await response.json()
    if (!/^[a-f0-9]{64}$/.test(result?.id)) throw new Error(t('Could not save this photo.', 'Impossible d’enregistrer cette photo.', 'Foto konnte nicht gespeichert werden.'))
    return result.id
  }
  const id = crypto.getRandomValues(new Uint32Array(4)).join('-')
  return accessFiles('readwrite', files => files.add(blob, id))
}
