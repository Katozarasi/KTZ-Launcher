const { DistributionAPI, HeliosDistribution } = require('helios-core/common')
const { applyMinecraftJavaRequirements } = require('./javaruntime')

// Helios caches resolved module paths. Rebuild that cache when the user
// changes the data directory, including when a refresh falls back offline.
class ConfiguredDistributionAPI extends DistributionAPI {
    constructor(launcherDirectory, resolveDirectories, remoteUrl, devMode, bundledServer = null) {
        super(launcherDirectory, null, null, remoteUrl, devMode)
        this.resolveDirectories = resolveDirectories
        this.bundledServer = bundledServer
    }

    syncDirectories() {
        const { commonDir, instanceDir } = this.resolveDirectories()
        if(this.commonDir === commonDir && this.instanceDir === instanceDir) return
        this.commonDir = commonDir
        this.instanceDir = instanceDir
        if(this.rawDistribution != null) {
            this.distribution = new HeliosDistribution(this.rawDistribution, commonDir, instanceDir)
        }
    }

    // The pack installer and its loader belong to this launcher version.
    // Keep the remote distribution and older launchers' disk cache unchanged.
    resolveDistribution(data) {
        const pack = this.bundledServer
        if(data && pack && data.getServerById(pack.id)?.rawServer !== pack) {
            const raw = data.rawDistribution
            const servers = raw.servers.filter(server => server.id !== pack.id)
            this.distribution = new HeliosDistribution({
                ...raw, servers: [...servers, pack]
            }, this.commonDir, this.instanceDir)
            data = this.distribution
        }
        return applyMinecraftJavaRequirements(data)
    }

    async getDistribution() {
        this.syncDirectories()
        return this.resolveDistribution(await super.getDistribution())
    }

    async getDistributionLocalLoadOnly() {
        this.syncDirectories()
        return this.resolveDistribution(await super.getDistributionLocalLoadOnly())
    }

    async refreshDistributionOrFallback() {
        this.syncDirectories()
        return this.resolveDistribution(await super.refreshDistributionOrFallback())
    }
}

module.exports = ConfiguredDistributionAPI
