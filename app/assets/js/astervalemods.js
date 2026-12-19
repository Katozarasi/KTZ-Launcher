const fs = require('fs-extra')
const path = require('path')
const crypto = require('crypto')
const AdmZip = require('adm-zip')

const OVERRIDES = '.ktz-local-mods.json'

function sha256(file){
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256')
        fs.createReadStream(file)
            .on('data', chunk => hash.update(chunk))
            .once('error', reject)
            .once('end', () => resolve(hash.digest('hex')))
    })
}

function digest(data){
    return crypto.createHash('sha256').update(data).digest('hex')
}

function isMod(name){
    return typeof name === 'string' && name.startsWith('mods/') && /\.(jar|zip)$/i.test(name)
}

function validatePath(name){
    if(!isMod(name) || name.split('/').some(part => !part || /[\\:*?"<>|]|[. ]$/.test(part))){
        throw new Error('잘못된 관리 모드 경로입니다. ' + name)
    }
    return name
}

// Only accept an exact match with the last known set, never a truncated inventory.
function checkIndex(files, managed){
    const mods = files.filter(item => isMod(item.path))
    const expected = new Set(managed.filter(isMod))
    const seen = new Set()
    for(const {path: name, size, sha256: hash} of mods){
        validatePath(name)
        if(!expected.delete(name) || seen.has(name.toLowerCase()) ||
            !Number.isSafeInteger(size) || size <= 0 || !/^[a-f0-9]{64}$/.test(hash)){
            throw new Error('관리 모드 파일 정보가 올바르지 않습니다. ' + name)
        }
        seen.add(name.toLowerCase())
    }
    if(expected.size || !mods.length) throw new Error('관리 모드 목록이 불완전합니다.')
    return mods
}

// The caller supplies a staged, SHA-256 verified release, never the live profile.
async function fromStaging(root, managed){
    const files = []
    for(const name of managed.filter(isMod)){
        const file = path.join(root, validatePath(name))
        files.push({ path: name, size: fs.statSync(file).size, sha256: await sha256(file) })
    }
    return checkIndex(files, managed)
}

function fromArchive(zip){
    const mods = []
    for(const entry of zip.getEntries()){
        if(!isMod(entry.entryName)) continue
        const data = entry.getData()
        mods.push({ path: validatePath(entry.entryName), size: data.length, sha256: digest(data) })
    }
    return mods
}

function patchedIndex(files, patch){
    if(!patch) return files
    const index = new Map(files.map(item => [item.path, item]))
    for(const name of patch.remove) index.delete(name)
    for(const {path: name, size, sha256} of patch.files){
        if(isMod(name)) index.set(validatePath(name), { path: name, size, sha256 })
    }
    return [...index.values()]
}

// Local builds must be explicitly named and scoped to an installed release.
// A renamed development JAR can replace its original managed path.
function localOverrides(root, version, index){
    const file = path.join(root, OVERRIDES)
    const protectedPaths = new Set()
    if(!fs.existsSync(file)) return protectedPaths
    const local = fs.readJsonSync(file)
    if(!index || local.packId !== 'astervale' || local.version !== version || !Array.isArray(local.mods) || !local.mods.length){
        throw new Error('로컬 개발 모드를 보호하기 위해 팩 교체를 중단했습니다. ' + OVERRIDES + ' 파일을 확인하세요.')
    }
    for(const item of local.mods){
        const name = validatePath(typeof item === 'string' ? item : item?.path)
        const replacement = validatePath(item?.replacement ?? name)
        const conflict = replacement !== name && (fs.existsSync(path.join(root, name)) ||
            index.some(row => row.path.toLowerCase() === replacement.toLowerCase()))
        if(conflict || !index.some(row => row.path === name) || !fs.statSync(path.join(root, replacement), {throwIfNoEntry: false})?.isFile()){
            throw new Error('로컬 개발 모드의 경로 또는 중복을 확인하세요. ' + name)
        }
        protectedPaths.add(name)
        protectedPaths.add(replacement)
    }
    return protectedPaths
}

async function damaged(root, files, overrides){
    const invalid = []
    for(const item of files){
        if(overrides.has(item.path)) continue
        const target = path.join(root, validatePath(item.path))
        const stat = fs.lstatSync(target, { throwIfNoEntry: false })
        if(stat && !stat.isFile()) throw new Error('관리 모드가 일반 파일이 아닙니다. ' + item.path)
        if(!stat || stat.size !== item.size || await sha256(target) !== item.sha256) invalid.push(item)
    }
    return invalid
}

// Download and verify every replacement before moving the first original.
// Stage inside the instance for same-volume renames, outside NeoForge's mods dir.
async function repair(root, invalid, getArchive, patch, fetchPatch, backupRoot){
    if(!invalid.length) return
    const work = fs.mkdtempSync(path.join(root, '.ktz-mod-repair-'))
    const replaced = []
    let keepBackup = false
    try {
        let archive
        for(const item of invalid){
            const source = path.join(work, 'new', item.path)
            fs.ensureDirSync(path.dirname(source))
            const override = patch?.files.find(p => p.path === item.path && p.sha256 === item.sha256)
            if(override){
                await fetchPatch(override, source)
            } else {
                archive ??= new AdmZip(await getArchive())
                const data = archive.readFile(item.path)
                if(!data || data.length !== item.size || digest(data) !== item.sha256){
                    throw new Error('클라이언트팩 모드 검증에 실패했습니다. ' + item.path)
                }
                fs.writeFileSync(source, data)
            }
        }
        for(const {path: name} of invalid){
            const target = path.join(root, name)
            const backup = path.join(work, 'old', name)
            fs.ensureDirSync(path.dirname(target))
            if(fs.existsSync(target)){
                fs.ensureDirSync(path.dirname(backup))
                fs.renameSync(target, backup)
            }
            replaced.push({target, backup})
            fs.renameSync(path.join(work, 'new', name), target)
        }
        if((await damaged(root, invalid, new Set())).length) throw new Error('복구한 모드의 최종 검증에 실패했습니다.')
    } catch(err) {
        for(const {target, backup} of replaced.reverse()){
            try {
                fs.rmSync(target, { force: true })
                if(fs.existsSync(backup)) fs.renameSync(backup, target)
            } catch(restoreError) {
                keepBackup = true
                console.error('[KTZ AsterVale] Mod rollback incomplete:', work, restoreError)
            }
        }
        if(keepBackup) throw new Error('모드 복구 중 원본 파일이 잠겨 백업을 보존했습니다. ' + work, {cause: err})
        throw err
    } finally {
        if(!keepBackup && fs.existsSync(path.join(work, 'old'))){
            try {
                const retained = path.join(backupRoot, Date.now() + '-' + path.basename(work))
                fs.moveSync(path.join(work, 'old'), retained)
                console.log('[KTZ AsterVale] Preserved pre-repair mod files:', retained)
            } catch(err) {
                keepBackup = true
                console.warn('[KTZ AsterVale] Kept pre-repair files:', work, err.message)
            }
        }
        if(!keepBackup) fs.removeSync(work)
    }
}

module.exports = { sha256, checkIndex, fromStaging, fromArchive, patchedIndex, localOverrides, damaged, repair }
