const AdmZip = require('adm-zip')
const fs = require('node:fs')
const path = require('node:path')

const filename = 'ktz-sunlit-render-fix.jar'
const platform = 'mods/Platform-forge-1.20.1-1.4.2.jar'
const metadata = `modLoader="lowcodefml"
loaderVersion="[47,48)"
license="MIT"

[[mods]]
modId="ktz_sunlit_render_fix"
version="1.0.1"
displayName="KTZ Sunlit Render Fix"
displayTest="IGNORE_ALL_VERSION"
description="Prevents concurrent modification during Platform client model loading."

[[dependencies.ktz_sunlit_render_fix]]
modId="platform"
mandatory=true
versionRange="[1.4.2]"
ordering="NONE"
side="CLIENT"
`

// Forge loads this client compatibility patch alongside the original, pinned JARs.
function renderFix(files) {
    if(!files.some(entry => entry.path === platform && entry.hash === '90a8dbe620614f4be677e43071cfaf01bbad382ad3354088d6caaf182fca7166')) {
        throw new Error('Review the Sunlit render fix for this Platform version')
    }
    const archive = new AdmZip()
    const script = fs.readFileSync(path.join(__dirname, '../sunlitvalley/render-fix.js'), 'utf8')
    for(const [name, contents] of [
        ['pack.mcmeta', JSON.stringify({pack: {pack_format: 15, description: 'KTZ Sunlit Render Fix'}})],
        ['META-INF/mods.toml', metadata],
        ['META-INF/coremods.json', JSON.stringify({ktz_sunlit_render_fix: 'coremods/render-fix.js'})],
        ['coremods/render-fix.js', script.replace(/\r\n/g, '\n')]
    ]) {
        archive.addFile(name, Buffer.from(contents)).header.time = new Date(2026, 0, 1)
    }
    return archive.toBuffer()
}

module.exports = {filename, renderFix}
