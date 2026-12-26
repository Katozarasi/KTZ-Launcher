const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const AdmZip = require('adm-zip')
const {recoverOptions} = require('../app/assets/js/sunlitsavedoptions')

const defaults = new AdmZip(path.join(__dirname, '../app/assets/sunlitvalley/korean.zip'))
    .getEntry('configureddefaults/options.txt').getData()
const stack = [
    '[Render thread/INFO] [net.minecraft.client.Minecraft/]: Caught error loading resourcepacks, removing all selected resourcepacks',
    'java.util.concurrent.CompletionException: java.util.ConcurrentModificationException',
    '\tat java.util.concurrent.CompletableFuture.encodeThrowable(CompletableFuture.java:315) ~[?:?]',
    'Caused by: java.util.ConcurrentModificationException',
    '\tat java.util.HashMap$HashIterator.nextNode(HashMap.java:1597) ~[?:?]',
    '\tat net.minecraft.client.resources.model.ModelBakery.handler$ind000$addModel(ModelBakery.java:3059) ~[client.jar]',
    '[Render thread/ERROR] [net.minecraft.client.Minecraft/FATAL]: Reported exception thrown!'
].join('\r\n')
const initial = 'foo:한글\r\nresourcePacks:[]\nincompatibleResourcePacks:[]\r\nlang:en_us\r\nmusic:0.25'

async function check(root) {
    const file = path.join(root, 'options.txt')
    const logs = path.join(root, 'logs')
    const log = path.join(logs, 'latest.log')
    const recover = () => recoverOptions(root, defaults)
    await fs.writeFile(file, initial)
    assert.equal(await recover(), false)
    await fs.mkdir(logs)
    for(const invalid of [
        '', stack.replace('removing all selected resourcepacks', 'other'),
        stack.replaceAll('ConcurrentModificationException', 'OtherException'),
        stack.replace('$addModel', '$other'), stack.replace('ModelBakery.handler', 'Other.handler'),
        stack.replace('\tat net.', '[other event]\r\n\tat net.')
    ]) {
        await fs.writeFile(log, invalid)
        assert.equal(await recover(), false)
        assert.equal(await fs.readFile(file, 'utf8'), initial)
    }
    await fs.writeFile(log, stack)
    for(const custom of [
        initial.replace('en_us', 'ja_jp'), initial.replace('resourcePacks:[]', 'resourcePacks:["file/custom.zip"]'),
        initial.replace('incompatibleResourcePacks:[]', 'incompatibleResourcePacks:["x"]'),
        initial.replace('lang:en_us', ''), initial + '\nlang:ko_kr'
    ]) {
        await fs.writeFile(file, custom)
        assert.equal(await recover(), false)
        assert.equal(await fs.readFile(file, 'utf8'), custom)
    }
    await fs.writeFile(file, initial)
    const realLogs = path.join(root, 'other')
    await fs.rename(logs, realLogs)
    await fs.symlink(realLogs, logs, 'junction')
    assert.equal(await recover(), false)
    await fs.unlink(logs)
    await fs.rename(realLogs, logs)
    const linked = path.join(root, 'linked')
    for(const source of [file, log]) {
        await fs.link(source, linked)
        assert.equal(await recover(), false)
        await fs.unlink(linked)
    }
    assert.deepEqual((await fs.readdir(root)).sort(), ['logs', 'options.txt'])
    for(const lang of ['en_us', 'ko_kr']) {
        const before = initial.replace('en_us', lang)
        await fs.writeFile(file, before)
        assert.equal(await recover(), true)
        const after = await fs.readFile(file, 'utf8')
        assert.equal(after, before.replace(/^(lang|resourcePacks|incompatibleResourcePacks):[^\r\n]*/gm,
            (_, key) => defaults.toString().split(/\r?\n/).find(line => line.startsWith(key + ':'))))
        assert.ok(after.includes('file/선릿 한글화.zip'))
        assert.equal(await recover(), false)
        const backups = (await fs.readdir(root)).filter(n => n.endsWith('.bak'))
        assert.equal(backups.length, lang === 'en_us' ? 1 : 2)
        const copies = await Promise.all(backups.map(n => fs.readFile(path.join(root, n), 'utf8')))
        assert.ok(copies.includes(before))
        assert.ok(copies.includes(initial))
    }
    assert.ok(!(await fs.readdir(root)).some(n => n.endsWith('.tmp')))
}

async function main() {
    const dir = require('node:os').tmpdir()
    await fs.mkdir(dir, {recursive: true})
    const root = await fs.mkdtemp(path.join(dir, 'options-'))
    try {
        await check(root)
        console.log('Sunlit Valley options recovery passed')
    } finally {
        await fs.rm(root, {recursive: true, force: true})
    }
}

main().catch(err => {
    console.error(err)
    process.exitCode = 1
})
