const path = require('node:path')
const { DistributionIndexProcessor, MojangIndexProcessor } = require('helios-core/dl')
const { download } = require('./transfer')

// Run the same Helios processors against the exact distribution selected for this launch.
// Only their transport is replaced; verified files remain valid after an interrupted batch.
async function prepareFiles(config, distro, raw, ui) {
    const common = config.getCommonDirectory()
    if(raw.id === 'prominence2') {
        await require('./prominence2').installLoader(common, distro.getServerById(raw.id))
    }
    const roots = [common, path.join(config.getInstanceDirectory(), raw.id)].map(dir => path.resolve(dir) + path.sep)
    const mojang = new MojangIndexProcessor(common, raw.minecraftVersion)
    const distribution = new DistributionIndexProcessor(common, distro, raw.id)
    const processors = [mojang, distribution]
    for(const processor of processors) await processor.init()
    const count = processors.reduce((sum, p) => sum + p.totalStages(), 0)
    let done = 0
    const queue = new Map()
    for(const processor of processors) {
        const invalid = await processor.validate(async () => ui.checked(++done, count))
        for(const asset of Object.values(invalid).flat()) {
            const target = path.resolve(asset.path)
            if(!roots.some(root => target.startsWith(root))) throw new Error('Invalid game asset path')
            if(queue.has(target) && queue.get(target).hash !== asset.hash) throw new Error('Conflicting game asset hashes')
            queue.set(target, asset)
        }
    }
    if(queue.size) {
        ui.downloading(queue.size)
        await download([...queue.values()], ui.hooks)
        for(const processor of processors) await processor.postDownload()
    }
    return {
        modLoaderData: await distribution.loadModLoaderVersionJson(),
        versionData: mojang.versionJson || await mojang.getVersionJson()
    }
}

module.exports = { prepareFiles }
