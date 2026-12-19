const fs = require('node:fs/promises')

const patterns = [
    ['1003', /INVALID_SESSION|invalid session|failed to verify username|invalid credentials|invalid token|unauthorized|authentication servers are down/i],
    ['1001', /outofmemoryerror|could not reserve enough space|java heap space|GC overhead limit/i],
    ['1002', /unsupportedclassversionerror|JAVA_SCAN_TIMEOUT|JAVA_HOME|requires java|java.*버전|java.*download|NeoForge installation|NeoForge runtime|no compatible java/i],
    ['1004', /incompatible mods|modloadingexception|duplicate mods|mod resolution encountered|missing or unsupported mandatory|mixinapplyerror|modloadingissue|conflicting game asset|모드.*충돌/i],
    ['1005', /ENOSPC|not enough space on the disk|disk full|디스크 공간/i],
    ['1007', /failed to (?:download|load|apply).*resource ?pack|resource ?pack.*(?:failed|rejected)|server pack download failed/i],
    ['1006', /checksum|sha-?256|sha1 mismatch|md5 mismatch|size mismatch|invalid zip|zipexception|integrity|배포 명세|검증에 실패|손상/i],
    ['1008', /ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE|ERR_STREAM|ERR_NON_2XX|requesterror|HTTP [45]\d\d|timed out|연결을 확인|Content-Range/i],
    ['1009', /EACCES|EPERM|EBUSY|permission denied|access is denied/i]
]

function classify(err) {
    const input = typeof err === 'string' ? err : [err?.name, err?.code, err?.message, err?.cause?.code].join(' ')
    for(const [id, pattern] of patterns) {
        if(pattern.test(input)) return 'KTZ-' + id
    }
    return null
}

// Do not store raw console lines, crash reports, usernames or launch arguments.
async function lastDiagnosis(file) {
    const handle = await fs.open(file, 'r')
    try {
        const {size} = await handle.stat()
        const data = Buffer.alloc(Math.min(size, 256 * 1024))
        await handle.read(data, 0, data.length, size - data.length)
        for(const line of data.toString('utf8').split('\n').reverse()) {
            const code = classify(line)
            if(code) return code
        }
        return null
    } finally {
        await handle.close()
    }
}

function metrics({transferred, total, bytesPerSecond}) {
    const mb = value => (value / 1048576).toFixed(1)
    const rate = bytesPerSecond > 0 ? mb(bytesPerSecond) + ' MB/s' : ''
    const size = mb(transferred) + (total > 0 ? ' / ' + mb(total) : '') + ' MB'
    const seconds = rate && total > transferred ? Math.ceil((total - transferred) / bytesPerSecond) : 0
    const eta = seconds ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : ''
    return [size, rate, eta && 'ETA ' + eta].filter(Boolean).join('  ·  ')
}

module.exports = { classify, lastDiagnosis, metrics }
