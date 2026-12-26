const ConfiguredDistributionAPI = require('./configureddistribution')

const ConfigManager = require('./configmanager')

exports.REMOTE_DISTRO_URL = 'https://raw.githubusercontent.com/Katozarasi/KTZ-Launcher/main/distribution.json'

const api = new ConfiguredDistributionAPI(
    ConfigManager.getLauncherDirectory(),
    () => ({
        commonDir: ConfigManager.getCommonDirectory(),
        instanceDir: ConfigManager.getInstanceDirectory()
    }),
    exports.REMOTE_DISTRO_URL,
    false,
    require('./sunlitvalley').profile
)

exports.DistroAPI = api

// Use the same visibility rules at startup and in both server pickers.
exports.isServerSelectable = function(server){
    const raw = server?.rawServer
    if(raw == null) return false
    if(raw.ktz?.serverSelectVisible != null) return raw.ktz.serverSelectVisible === true
    return raw.id === 'astervale'
}
