const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { once } = require('node:events')
const { pipeline } = require('node:stream/promises')
const got = require('got')

async function digest(file, algo) {
    const hash = createHash(algo)
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
    return hash.digest('hex')
}

async function length(file) {
    try {
        const info = await fs.promises.lstat(file)
        if(!info.isFile()) throw new Error('Invalid download target')
        return info.size
    } catch(err) {
        if(err.code === 'ENOENT') return 0
        throw err
    }
}

// Partials belong to one content hash, not merely one URL or version.
async function receive(asset, options, report) {
    const { signal, stream = got.stream } = options
    const { url, path: target, algo, size } = asset
    const hash = String(asset.hash).toLowerCase()
    const expected = { md5: 32, sha1: 40, sha256: 64 }[algo]
    if(hash.length !== expected || !/^[a-f0-9]+$/.test(hash)) throw new Error('Invalid download checksum')
    if(!/^https:\/\//i.test(url) && !/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) throw new Error('Invalid download URL')
    const dir = path.dirname(target)
    const partial = path.join(dir, '.' + createHash('sha256').update(path.basename(target) + ':' + hash).digest('hex') + '.part')
    const discard = () => fs.promises.rm(partial, {force: true})
    const commit = async () => {
        if(await digest(partial, algo) !== hash) {
            await discard()
            throw new Error((algo === 'sha256' ? 'SHA-256' : algo) + ' mismatch')
        }
        signal.throwIfAborted()
        await fs.promises.rename(partial, target)
    }
    await fs.promises.mkdir(dir, {recursive: true})
    for(let attempt = 0; attempt < 3; attempt++) {
        signal.throwIfAborted()
        let start = await length(partial)
        if(start && size && start >= size) {
            if(start === size && await digest(partial, algo) === hash) {
                signal.throwIfAborted()
                await fs.promises.rename(partial, target)
                report(size, size, 0)
                return
            }
            await discard()
            start = 0
        }
        const headers = {'accept-encoding': 'identity'}
        if(start) headers.range = 'bytes=' + start + '-'
        let request
        try {
            request = stream(url, {
                headers, decompress: false, throwHttpErrors: false, retry: {limit: 0},
                timeout: {response: 30000, socket: 45000},
                hooks: {beforeRedirect: [redirect => {
                    if(redirect.url.protocol !== 'https:') throw new Error('Invalid download redirect')
                }]}
            })
            const [res] = await once(request, 'response', {signal})
            const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers['content-range'] || '')
            if(res.statusCode === 416 || (res.statusCode === 206 &&
                (!range || +range[1] !== start || +range[2] !== +range[3] - 1 || (size && +range[3] !== size)))) {
                await discard()
                if(start && attempt < 2) continue
                throw new Error('Invalid Content-Range')
            }
            if(res.statusCode === 200) start = 0
            else if(res.statusCode !== 206) throw new Error('HTTP ' + res.statusCode)
            const total = size || (+res.headers['content-length'] + start) || 0
            let received = start
            report(start, total, 0)
            request.on('data', chunk => {
                received += chunk.length
                if(total && received > total) {
                    request.destroy(new Error('Download size mismatch'))
                    return
                }
                report(received, total, chunk.length)
            })
            await pipeline(request, fs.createWriteStream(partial, {flags: start ? 'a' : 'w'}), {signal})
            if(total && await length(partial) !== total) throw new Error('Download size mismatch')
            await commit()
            return
        } catch(err) {
            signal.throwIfAborted()
            if(attempt === 2 || !['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE'].includes(err.code)) throw err
        } finally {
            request?.destroy()
        }
    }
}

// Abort siblings on failure and wait for all handles to close before unlocking PLAY.
async function download(assets, hooks = {}) {
    if(!assets.length) return
    const controller = new AbortController()
    const {signal} = controller
    const slots = assets.map(asset => ({bytes: 0, size: asset.size || 0}))
    let total = slots.reduce((n, item) => n + item.size, 0)
    let bytes = 0, traffic = 0, next = 0, last = 0, rate = 0
    let since = Date.now()
    const update = (slot, done, size, delta) => {
        bytes += done - slot.bytes
        total += size - slot.size
        slot.bytes = done
        slot.size = size
        traffic += delta
        const now = Date.now()
        if(now - last < 150 && bytes !== total && bytes !== delta) return
        if(now - since >= 400) {
            const sample = traffic * 1000 / (now - since)
            rate = rate ? rate * 0.6 + sample * 0.4 : sample
            since = now
            traffic = 0
        }
        last = now
        hooks.progress?.({transferred: bytes, total, bytesPerSecond: rate})
    }
    async function worker() {
        while(next < assets.length && !signal.aborted) {
            const index = next++
            try {
                await receive(assets[index], {signal, stream: hooks.stream}, (...args) => update(slots[index], ...args))
            } catch(err) {
                controller.abort(err)
            }
        }
    }
    hooks.cancel?.(() => controller.abort(Object.assign(new Error('Download interrupted'), {code: 'KTZ_CANCEL'})))
    try {
        await Promise.all(Array.from({length: Math.min(10, assets.length)}, worker))
        signal.throwIfAborted()
    } finally {
        hooks.cancel?.(null)
    }
}

module.exports = {download, digest}
