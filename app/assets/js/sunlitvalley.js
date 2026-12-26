const path = require('node:path')
const { pathToFileURL } = require('node:url')

const artwork = name => pathToFileURL(path.join(__dirname, '../images/servers', name)).href
const thumbnail = artwork('sunlitvalley_thumb.png')
const background = artwork('sunlitvalley_bg.png')
const subtitle = 'Society: Sunlit Valley 4.2.3 · Forge 1.20.1'
const name = '선릿밸리'
const profile = {
    id: 'sunlitvalley', name, description: subtitle, version: '4.2.3', icon: thumbnail,
    address: '', minecraftVersion: '1.20.1', mainServer: false, autoconnect: false,
    javaOptions: { supported: '17.x', suggestedMajor: 17, ram: { minimum: 6144, recommended: 8192 } },
    ktz: {
        loader: 'forge', loaderVersion: '47.4.0', loaderName: 'Forge', displayAddress: 'Forge 47.4.0',
        serverSelectVisible: true, maintenance: false, shortName: name,
        subtitle, thumbnail, landingBackground: background, serverSelectBackground: background,
        i18n: {
            ko_KR: { name, subtitle },
            en_US: { name: 'Sunlit Valley', subtitle },
            ja_JP: { name: 'サンリットバレー', subtitle }
        }
    },
    modules: []
}

module.exports = {profile}
