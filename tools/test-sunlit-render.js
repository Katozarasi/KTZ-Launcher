const assert = require('node:assert/strict')
const vm = require('node:vm')
const AdmZip = require('adm-zip')
const {renderFix} = require('../app/assets/js/sunlitrenderfix')
const {files} = require('../app/assets/sunlitvalley/manifest.json')

assert.throws(() => renderFix([]), /Platform version/)
const data = renderFix(files)
assert.deepEqual(data, renderFix(files))
const zip = new AdmZip(data)
// Forge 1.20.1 scans every mod as a resource pack, including lowcodefml patches.
const {pack} = JSON.parse(zip.readAsText('pack.mcmeta'))
assert.equal(pack.pack_format, 15)
assert.ok(pack.description.trim())
const entry = JSON.parse(zip.readAsText('META-INF/coremods.json')).ktz_sunlit_render_fix
const script = zip.readAsText(entry)
const op = {NEW: 187, DUP: 89, INVOKESPECIAL: 183, PUTSTATIC: 179}
const Java = {type: name => name === 'org.objectweb.asm.Opcodes' ? op : {log() {}}}
const fixes = vm.runInNewContext(script + '\ninitializeCoreMod()', {Java})
const classes = Object.values(fixes).map(x => x.target.class).sort()
assert.deepEqual(classes, ['DynamicItemRenderer', 'ItemRendererRegistry'].map(name =>
    'com.blackgear.platform.client.v2.render.' + name))

for(const {target, transformer} of Object.values(fixes)) {
    assert.equal(target.type, 'METHOD')
    assert.equal(target.methodName, '<clinit>')
    assert.equal(target.methodDesc, '()V')
    const owner = target.class.replaceAll('.', '/')
    const hash = 'java/util/HashMap'
    const concurrent = 'java/util/concurrent/ConcurrentHashMap'
    function apply(field) {
        const insns = [
            {getOpcode: () => op.NEW, desc: hash}, {getOpcode: () => op.DUP},
            {getOpcode: () => op.INVOKESPECIAL, owner: hash, name: '<init>', desc: '()V'},
            {getOpcode: () => op.PUTSTATIC, owner, name: 'RENDERERS', desc: 'Ljava/util/Map;', ...field}
        ]
        const method = {instructions: {size: () => insns.length, get: i => insns[i]}}
        assert.equal(transformer(method), method)
        return [insns[0].desc, insns[2].owner]
    }
    assert.deepEqual(apply({}), [concurrent, concurrent])
    for(const other of [{owner: 'other'}, {name: 'OTHER'}, {desc: 'Ljava/util/HashMap;'}]) {
        assert.deepEqual(apply(other), [hash, hash])
    }
}
console.log('Sunlit Valley client render fix passed')
