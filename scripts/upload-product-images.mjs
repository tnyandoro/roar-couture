#!/usr/bin/env node
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'

const BUCKET = 'product-images'
const MAX_FILE_BYTES = 5 * 1024 * 1024
const CONCURRENCY = 3
const MIME_TYPES = new Map([
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.png', 'image/png'],
  ['.webp', 'image/webp'], ['.avif', 'image/avif'],
])

function parseEnv(contents) {
  const values = {}
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
    if (!match) continue
    let value = match[2]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    else value = value.replace(/\s+#.*$/, '').trim()
    values[match[1]] ??= value
  }
  return values
}

async function loadLocalEnv(root) {
  for (const filename of ['.env.local', '.env']) {
    try {
      const values = parseEnv(await readFile(path.join(root, filename), 'utf8'))
      for (const [key, value] of Object.entries(values)) process.env[key] ??= value
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue
    const fullPath = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await walk(fullPath))
    else if (entry.isFile() && MIME_TYPES.has(path.extname(entry.name).toLowerCase())) files.push(fullPath)
  }
  return files
}

const csvCell = (value) => '"' + String(value ?? '').replaceAll('"', '""') + '"'

function storagePathFor(root, file) {
  const relative = path.relative(root, file).split(path.sep).join('/')
  return 'catalogue/' + relative.split('/').map((part) => part.replace(/[^\w.-]+/g, '-')).join('/')
}

async function main() {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const folderArg = args.find((arg) => !arg.startsWith('--'))
  if (!folderArg) {
    console.error('Usage: npm run upload:product-images -- "C:\\path\\to\\clothing-photos" [--dry-run]')
    process.exitCode = 1
    return
  }

  const root = process.cwd()
  const folder = path.resolve(folderArg)
  const files = await walk(folder)
  if (!files.length) {
    console.log('No supported images found. Supported formats: JPG, PNG, WebP and AVIF.')
    return
  }

  const candidates = []
  for (const file of files) {
    const fileStat = await stat(file)
    candidates.push({
      file,
      mimeType: MIME_TYPES.get(path.extname(file).toLowerCase()),
      size: fileStat.size,
      objectPath: storagePathFor(folder, file),
    })
  }

  const rejected = candidates.filter((item) => item.size > MAX_FILE_BYTES || item.size === 0)
  const uploadable = candidates.filter((item) => item.size <= MAX_FILE_BYTES && item.size > 0)
  console.log('Found ' + candidates.length + ' image(s): ' + uploadable.length + ' ready, ' + rejected.length + ' rejected (empty or over 5 MB).')
  for (const item of rejected) console.log('SKIP  ' + path.relative(folder, item.file) + ' — ' + (item.size / 1024 / 1024).toFixed(2) + ' MB; bucket limit is 5 MB.')

  if (dryRun) {
    for (const item of uploadable) console.log('READY ' + path.relative(folder, item.file) + ' → ' + BUCKET + '/' + item.objectPath)
    console.log('Dry run complete. No files were uploaded.')
    return
  }

  await loadLocalEnv(root)
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Add both to a local .env.local file. Never use a VITE_ prefix for the secret key.')
    process.exitCode = 1
    return
  }

  const results = new Array(uploadable.length)
  let nextIndex = 0
  async function worker() {
    while (true) {
      const index = nextIndex++
      if (index >= uploadable.length) return
      const item = uploadable[index]
      const relativeName = path.relative(folder, item.file)
      try {
        const bytes = await readFile(item.file)
        const encodedPath = item.objectPath.split('/').map(encodeURIComponent).join('/')
        const endpoint = url.replace(/\/$/, '') + '/storage/v1/object/' + BUCKET + '/' + encodedPath
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            apikey: key,
            Authorization: 'Bearer ' + key,
            'Content-Type': item.mimeType,
            'Cache-Control': 'max-age=31536000',
            'x-upsert': 'false',
          },
          body: bytes,
        })
        const responseText = await response.text()
        let payload = {}
        try { payload = responseText ? JSON.parse(responseText) : {} } catch { payload = { message: responseText } }
        if (!response.ok) {
          throw new Error(payload.message || payload.error || payload.msg || ('Storage returned HTTP ' + response.status))
        }
        const storagePath = payload.Key?.replace(BUCKET + '/', '') || item.objectPath
        const publicUrl = url.replace(/\/$/, '') + '/storage/v1/object/public/' + BUCKET + '/' + encodedPath
        results[index] = { filename: relativeName, storage_path: storagePath, public_url: publicUrl, status: 'uploaded', error: '' }
        console.log('OK    ' + relativeName)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        results[index] = { filename: relativeName, storage_path: item.objectPath, public_url: '', status: 'failed', error: message }
        console.error('FAIL  ' + relativeName + ' — ' + message)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, uploadable.length) }, () => worker()))

  const manifest = [
    ['filename', 'storage_path', 'public_url', 'status', 'error'].join(','),
    ...results.map((row) => [row.filename, row.storage_path, row.public_url, row.status, row.error].map(csvCell).join(',')),
  ].join('\n')
  const manifestPath = path.join(root, 'product-image-uploads.csv')
  await writeFile(manifestPath, manifest + '\n', 'utf8')
  const uploaded = results.filter((row) => row.status === 'uploaded').length
  const failed = results.length - uploaded
  console.log('\nFinished: ' + uploaded + ' uploaded, ' + failed + ' failed.')
  console.log('CSV manifest: ' + manifestPath)
  if (failed) process.exitCode = 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
