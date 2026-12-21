const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { MavenUtil } = require('helios-core/common')

const game = '1.20.1'
const loader = '0.19.5'
const profileUrl = `https://meta.fabricmc.net/v2/versions/loader/${game}/${loader}/profile/json`
const output = path.resolve(__dirname, '../app/assets/js/prominence-loader.json')
const digest = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex')

async function getBytes(url) {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
    if(!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
    return Buffer.from(await response.arrayBuffer())
}

async function buildLibrary(lib) {
    const file = MavenUtil.mavenIdentifierAsPath(lib.name)
    if(lib.url !== 'https://maven.fabricmc.net/' || !/^[\w.+/-]+$/.test(file) || file.includes('..')) {
        throw new Error(`Unexpected Maven location for ${lib.name}`)
    }
    const url = lib.url + file
    const bytes = await getBytes(url)
    // Fabric Meta omits the intermediary and loader checksums. Maven has both.
    const sha256 = lib.sha256 || (await getBytes(url + '.sha256')).toString().trim()
    if(digest('sha256', bytes) !== sha256 || (lib.size != null && lib.size !== bytes.length)) {
        throw new Error(`Invalid Fabric library: ${lib.name}`)
    }
    return {
        id: lib.name, name: lib.name, type: 'Library',
        artifact: { size: bytes.length, MD5: digest('md5', bytes), path: file, url }
    }
}

async function build() {
    const profile = JSON.parse((await getBytes(profileUrl)).toString())
    const { id, inheritsFrom, type, mainClass, arguments: args, libraries } = profile
    const names = new Set(libraries.map(lib => lib.name))
    const loaderId = `net.fabricmc:fabric-loader:${loader}`
    if(id !== `fabric-loader-${loader}-${game}` || inheritsFrom !== game ||
        mainClass !== 'net.fabricmc.loader.impl.launch.knot.KnotClient' ||
        !Array.isArray(args?.game) || !Array.isArray(args.jvm) ||
        names.size !== 8 || names.size !== libraries.length ||
        !names.has(loaderId) || !names.has(`net.fabricmc:intermediary:${game}`)) {
        throw new Error('Unexpected Prominence II Fabric profile')
    }
    const modules = await Promise.all(libraries.map(buildLibrary))
    // Meta regenerates time and releaseTime. Store the launch fields without
    // those timestamps so Helios can validate the same bytes on every install.
    const text = JSON.stringify({ id, inheritsFrom, type, mainClass, arguments: args, libraries })
    const manifest = {
        id, name: `Fabric Loader ${id} (version.json)`, type: 'VersionManifest',
        artifact: {
            size: Buffer.byteLength(text), MD5: digest('md5', text),
            url: profileUrl, ktzEmbeddedManifest: text
        }
    }
    const module = {
        id: loaderId, name: `Fabric Loader ${game}-${loader}`, type: 'Fabric',
        artifact: modules.find(lib => lib.id === loaderId).artifact,
        subModules: [manifest, ...modules.filter(lib => lib.id !== loaderId)]
    }
    await fs.writeFile(output, JSON.stringify(module, null, 2) + '\n')
    console.log(`Verified ${modules.length} Fabric artifacts and wrote ${output}`)
}

build().catch(error => {
    console.error(error)
    process.exitCode = 1
})
