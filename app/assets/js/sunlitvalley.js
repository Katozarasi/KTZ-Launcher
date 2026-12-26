const path = require('node:path')
const { pathToFileURL } = require('node:url')

const artwork = pathToFileURL(path.join(__dirname, '../images/servers/sunlitvalley_bg.png')).href
const subtitle = 'Society: Sunlit Valley 4.2.3 · Forge 1.20.1'
const name = '선릿벨리 서버'
const profile = {
    id: 'sunlitvalley', name, description: subtitle, version: '4.2.3', icon: artwork,
    address: '', minecraftVersion: '1.20.1', mainServer: false, autoconnect: false,
    javaOptions: { supported: '17.x', suggestedMajor: 17, ram: { minimum: 6144, recommended: 8192 } },
    ktz: {
        loader: 'forge', loaderVersion: '47.4.0', loaderName: 'Forge', displayAddress: 'Forge 47.4.0',
        serverSelectVisible: true, maintenance: false, shortName: name,
        subtitle, thumbnail: artwork, landingBackground: artwork, serverSelectBackground: artwork,
        i18n: {
            ko_KR: { name, subtitle },
            en_US: { name: 'Sunlit Valley Server', subtitle },
            ja_JP: { name: 'サンリットバレーサーバー', subtitle }
        }
    },
    modules: []
}

module.exports = {profile}
