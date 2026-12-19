const child_process = require('child_process')
const fs = require('fs-extra')
const path = require('path')
const { LoggerUtil } = require('helios-core')
const { Type } = require('helios-distribution-types')

const ProcessBuilder = require('./processbuilder')
const ConfigManager = require('./configmanager')

const logger = LoggerUtil.getLogger('NeoForgeProcessBuilder')

class NeoForgeProcessBuilder extends ProcessBuilder {

    constructor(distroServer, vanillaManifest, modManifest, authUser, launcherVersion) {
        super(distroServer, vanillaManifest, modManifest, authUser, launcherVersion)

        this.usingNeoForgeLoader = true
        this.neoForgeCommonDir = this.commonDir
        this.neoForgeLibPath = this.libPath
        this.neoForgeRuntimeId = this._defaultNeoForgeId()

        const officialMinecraftDir = this._officialMinecraftDir()
        if(officialMinecraftDir != null) {
            const runtime = this._findOfficialRuntime(officialMinecraftDir)
            if(runtime != null) {
                if(this._usesUnobfuscatedRuntime()) this.modManifest = fs.readJsonSync(runtime.json)
                this.neoForgeRuntimeId = runtime.id
                this.neoForgeCommonDir = officialMinecraftDir
                this.neoForgeLibPath = path.join(officialMinecraftDir, 'libraries')
                logger.info('Using official Minecraft directory for NeoForge runtime:', officialMinecraftDir)
                logger.info('Using NeoForge runtime id:', this.neoForgeRuntimeId)
                if(runtime.jar == null && !this._usesUnobfuscatedRuntime()) {
                    logger.info('NeoForge generated version jar missing; using launcher-provided generated jar fallback.')
                }
            } else {
                this.needsRuntime = true
            }
        }
    }

    async ensureRuntime(hooks) {
        if(!this.needsRuntime) return
        const root = this._officialMinecraftDir()
        if(!await this._installOfficialNeoForgeRuntime(root, hooks) || !this._findOfficialRuntime(root)) {
            throw new Error('NeoForge installation failed')
        }
    }

    build() {
        if(this.needsRuntime && this._usesUnobfuscatedRuntime()) throw new Error('NeoForge runtime missing')
        logger.info('Using dedicated NeoForge process builder.')
        return super.build()
    }

    _officialMinecraftDir() {
        if(this._usesUnobfuscatedRuntime()) {
            return path.join(this.commonDir, 'neoforge', this._neoForgeVersion())
        }
        return process.env.APPDATA != null ? path.join(process.env.APPDATA, '.minecraft') : null
    }

    _usesUnobfuscatedRuntime() {
        return /^26\./.test(this.vanillaManifest.id)
    }

    _defaultNeoForgeId() {
        return 'neoforge-' + this._neoForgeVersion()
    }

    _runtimeIdCandidates(minecraftDir) {
        const version = this._neoForgeVersion()
        const candidates = [
            this._defaultNeoForgeId(),
            this.vanillaManifest.id + '-neoforge-' + version,
            'neoforge-' + this.vanillaManifest.id + '-' + version
        ]

        const versionsDir = path.join(minecraftDir, 'versions')
        if(fs.existsSync(versionsDir)) {
            for(const entry of fs.readdirSync(versionsDir)) {
                const lower = entry.toLowerCase()
                if(lower.includes('neoforge') && lower.includes(version.toLowerCase())) {
                    candidates.push(entry)
                }
            }
        }

        return [...new Set(candidates)]
    }

    _findClientSrgJar(minecraftDir) {
        const librariesRoot = path.join(minecraftDir, 'libraries')
        if(!fs.existsSync(librariesRoot)) {
            return null
        }

        const stack = [librariesRoot]
        while(stack.length > 0) {
            const current = stack.pop()
            for(const entry of fs.readdirSync(current)) {
                const full = path.join(current, entry)
                const stat = fs.statSync(full)
                if(stat.isDirectory()) {
                    stack.push(full)
                } else if(entry.endsWith('-srg.jar') && entry.includes(this.vanillaManifest.id)) {
                    return full
                }
            }
        }

        return null
    }

    _findOfficialRuntime(minecraftDir) {
        const version = this._neoForgeVersion()
        const universalJar = path.join(minecraftDir, 'libraries', 'net', 'neoforged', 'neoforge', version, 'neoforge-' + version + '-universal.jar')
        const clientSrgJar = this._usesUnobfuscatedRuntime()
            ? path.join(minecraftDir, 'libraries', 'net', 'neoforged', 'minecraft-client-patched', version, `minecraft-client-patched-${version}.jar`)
            : this._findClientSrgJar(minecraftDir)

        if(!fs.existsSync(universalJar) || clientSrgJar == null || !fs.existsSync(clientSrgJar)) {
            return null
        }

        for(const id of this._runtimeIdCandidates(minecraftDir)) {
            const jar = path.join(minecraftDir, 'versions', id, id + '.jar')
            const json = path.join(minecraftDir, 'versions', id, id + '.json')

            if(fs.existsSync(json)) {
                let manifest
                try { manifest = fs.readJsonSync(json) } catch { continue }
                if(manifest.inheritsFrom !== this.vanillaManifest.id) continue
                if(this._usesUnobfuscatedRuntime() && (manifest.mainClass !== 'net.neoforged.fml.startup.Client' || !manifest.libraries?.length)) continue
                if(this._usesUnobfuscatedRuntime() && !(manifest.libraries || []).every(lib => {
                    const artifact = lib.downloads?.artifact
                    return artifact?.path && fs.existsSync(path.join(minecraftDir, 'libraries', artifact.path))
                })) continue
                return {
                    id,
                    jar: fs.existsSync(jar) ? jar : null,
                    json,
                    universalJar,
                    clientSrgJar
                }
            }
        }

        return null
    }

    _ensureLauncherProfiles(minecraftDir) {
        const profilesPath = path.join(minecraftDir, 'launcher_profiles.json')
        if(fs.existsSync(profilesPath)) {
            return
        }

        const now = new Date().toISOString()
        const profiles = {
            profiles: {},
            selectedProfile: null,
            clientToken: 'ktz-launcher',
            authenticationDatabase: {},
            launcherVersion: {
                name: 'KTZ Launcher',
                format: 21
            },
            settings: {},
            analyticsToken: '',
            analyticsFailcount: 0,
            created: now
        }

        fs.ensureDirSync(minecraftDir)
        fs.writeFileSync(profilesPath, JSON.stringify(profiles, null, 2), 'utf8')
        logger.info('Created minimal launcher_profiles.json for NeoForge installer:', profilesPath)
    }

    _installerUrl() {
        const version = this._neoForgeVersion()
        return 'https://maven.neoforged.net/releases/net/neoforged/neoforge/' + version + '/neoforge-' + version + '-installer.jar'
    }

    _installerPath() {
        const version = this._neoForgeVersion()
        return path.join(this.commonDir, 'installers', 'neoforge', version, 'neoforge-' + version + '-installer.jar')
    }

    async _downloadInstallerIfNeeded(hooks) {
        const {download, digest} = require('./transfer')
        const url = this._installerUrl()
        const file = this._installerPath()
        const raw = await require('got')(url + '.sha256', {timeout: {request: 30000}}).text()
        const hash = raw.trim().split(/\s+/)[0].toLowerCase()
        if(!/^[a-f0-9]{64}$/.test(hash)) throw new Error('NeoForge installer checksum missing')
        if(!await fs.pathExists(file) || await digest(file, 'sha256') !== hash) {
            await download([{url, path: file, hash, algo: 'sha256'}], hooks)
        }
        return file
    }

    async _runInstallerAttempt(javaExec, installerPath, minecraftDir, args) {
        logger.info('Running NeoForge installer:', args.join(' '))
        const status = await new Promise((resolve, reject) => {
            const installer = child_process.spawn(javaExec, ['-jar', installerPath, ...args], {
                cwd: minecraftDir, windowsHide: true, timeout: 600000, stdio: 'ignore'
            })
            installer.once('error', reject)
            installer.once('close', resolve)
        })
        if(status !== 0) {
            logger.warn('NeoForge installer attempt failed with exit code ' + status + '.')
            return false
        }

        if(this._findOfficialRuntime(minecraftDir) != null) {
            logger.info('NeoForge runtime installation verified.')
            return true
        }

        logger.warn('NeoForge installer exited successfully, but runtime verification failed for this argument set.')
        return false
    }

    async _installOfficialNeoForgeRuntime(minecraftDir, hooks) {
        fs.ensureDirSync(minecraftDir)
        this._ensureLauncherProfiles(minecraftDir)
        const installerPath = await this._downloadInstallerIfNeeded(hooks)
        const javaExec = ConfigManager.getJavaExecutable(this.server.rawServer.id) || 'java'
        const attempts = this._usesUnobfuscatedRuntime() ? [
            ['--install-client', minecraftDir]
        ] : [
            ['--install-client'], ['--installClient'],
            ['--install-client', minecraftDir], ['--installClient', minecraftDir]
        ]
        for(const args of attempts) {
            if(await this._runInstallerAttempt(javaExec, installerPath, minecraftDir, args)) return true
        }
        return false
    }

    _neoForgeVersion() {
        const rawVersion = this.server.rawServer.ktz?.loaderVersion || '21.4.157'
        const version = String(rawVersion).replace(/^neoforge-/, '')
        if(!/^\d+(?:\.\d+)+(?:-[a-zA-Z0-9.]+)?$/.test(version)) throw new Error('Invalid NeoForge version: ' + version)
        return version
    }

    _neoForgeId() {
        return this.neoForgeRuntimeId || this._defaultNeoForgeId()
    }

    _neoForgeVersionJar() {
        const id = this._neoForgeId()
        const version = this._neoForgeVersion()

        if(this._usesUnobfuscatedRuntime()) {
            // FML detects production from the unpatched vanilla bootstrap JAR.
            // It loads patched Minecraft and NeoForge itself via libraryDirectory.
            return path.join(this.commonDir, 'versions', this.vanillaManifest.id, this.vanillaManifest.id + '.jar')
        }

        const officialJar = path.join(this.neoForgeCommonDir, 'versions', id, id + '.jar')
        if(fs.existsSync(officialJar)) {
            return officialJar
        }

        const sourceJar = path.join(this.commonDir, 'libraries', 'net', 'neoforged', 'neoforge', version, this._defaultNeoForgeId() + '.jar')
        const sourceJson = path.join(this.commonDir, 'versions', this._defaultNeoForgeId(), this._defaultNeoForgeId() + '.json')

        const targetDir = path.join(this.gameDir, 'versions', this._defaultNeoForgeId())
        const targetJar = path.join(targetDir, this._defaultNeoForgeId() + '.jar')
        const targetJson = path.join(targetDir, this._defaultNeoForgeId() + '.json')

        fs.ensureDirSync(targetDir)

        if(fs.existsSync(sourceJar)) {
            if(!fs.existsSync(targetJar) || fs.statSync(targetJar).size !== fs.statSync(sourceJar).size) {
                fs.copySync(sourceJar, targetJar)
                logger.info('Copied generated NeoForge version jar to instance versions path:', targetJar)
            }
        } else {
            logger.warn('NeoForge generated version jar source missing:', sourceJar)
        }

        if(fs.existsSync(sourceJson)) {
            if(!fs.existsSync(targetJson) || fs.statSync(targetJson).size !== fs.statSync(sourceJson).size) {
                fs.copySync(sourceJson, targetJson)
                logger.info('Copied NeoForge version json to instance versions path:', targetJson)
            }
        } else if(this.modManifest != null) {
            fs.writeFileSync(targetJson, JSON.stringify(this.modManifest, null, 2), 'utf8')
            logger.info('Wrote NeoForge version json from loaded manifest:', targetJson)
        }

        return fs.existsSync(targetJar) ? targetJar : sourceJar
    }

    _libraryPathFromManifest(lib) {
        const artifact = lib.downloads?.artifact
        if(!artifact?.path) {
            return null
        }

        const preferred = path.join(this.neoForgeLibPath, artifact.path)
        if(fs.existsSync(preferred)) {
            return preferred
        }

        return path.join(this.libPath, artifact.path)
    }

    _vanillaLibraryPath(lib) {
        const artifact = lib.downloads?.artifact
        if(!artifact?.path) {
            return null
        }

        const preferred = path.join(this.neoForgeLibPath, artifact.path)
        if(fs.existsSync(preferred)) {
            return preferred
        }

        return path.join(this.libPath, artifact.path)
    }

    _excludedVanillaLibrary(lib) {
        const name = lib.name || ''

        if(name.startsWith('org.ow2.asm:')) {
            return true
        }

        return false
    }

    _orderedNeoForgeLibraries() {
        const libs = []
        const seen = new Set()

        const add = (filePath, label = null) => {
            if(filePath == null || !fs.existsSync(filePath) || seen.has(filePath)) {
                return
            }

            seen.add(filePath)
            libs.push(filePath)

            if(label != null) {
                logger.info('Added ' + label + ' to NeoForge classpath:', filePath)
            }
        }

        for(const lib of this.modManifest.libraries || []) {
            add(this._libraryPathFromManifest(lib))
        }

        for(const lib of this.vanillaManifest.libraries || []) {
            if(this._excludedVanillaLibrary(lib)) {
                logger.info('Skipping vanilla library already supplied by NeoForge module path:', lib.name)
                continue
            }

            if(lib.downloads?.artifact?.path != null && (this._usesUnobfuscatedRuntime() || !lib.name.includes('natives-')) &&
                require('helios-core/common').isLibraryCompatible(lib.rules, lib.natives)) {
                add(this._vanillaLibraryPath(lib))
            }
        }

        add(this._neoForgeVersionJar(), 'generated NeoForge version jar')

        this._processClassPathList(libs)

        logger.info('NeoForge classpath entries:', libs.length)
        return libs
    }

    classpathArg(_mods, tempNativePath) {
        // 26.x ships native JARs on the classpath and extracts them into the
        // per-library paths declared in Mojang's JVM arguments.
        if(!this._usesUnobfuscatedRuntime()) this._resolveMojangLibraries(tempNativePath)
        return this._orderedNeoForgeLibraries()
    }

    constructModList(mods) {
        const modsDir = path.join(this.gameDir, 'mods')
        fs.ensureDirSync(modsDir)

        const usesManagedClientPack = this.server.rawServer.ktz?.packManifest != null

        if(usesManagedClientPack) {
            logger.info('Preserving mods installed by the managed client pack:', modsDir)
        } else {
            for(const entry of fs.readdirSync(modsDir)) {
                if(entry.toLowerCase().endsWith('.jar')) {
                    fs.removeSync(path.join(modsDir, entry))
                }
            }
        }

        for(const mod of mods) {
            const source = mod.getPath()
            const target = path.join(modsDir, path.basename(source))
            fs.copySync(source, target)
            logger.info('Copied NeoForge mod to instance mods folder:', target)
        }

        logger.info('Using standard NeoForge mods folder discovery instead of --fml.modLists.')
        return []
    }

    resolveModConfiguration(modCfg, mdls) {
        let fMods = []
        let lMods = []

        for(const mdl of mdls) {
            const type = mdl.rawModule.type

            if(type === Type.ForgeMod || type === Type.FabricMod || type === Type.LiteMod || type === Type.LiteLoader) {
                const optional = !mdl.getRequired().value
                const enabled = ProcessBuilder.isModEnabled(
                    modCfg[mdl.getVersionlessMavenIdentifier()],
                    mdl.getRequired()
                )

                if(!optional || enabled) {
                    if(mdl.subModules.length > 0) {
                        const subCfg = modCfg[mdl.getVersionlessMavenIdentifier()]?.mods || {}
                        const resolved = this.resolveModConfiguration(subCfg, mdl.subModules)
                        fMods = fMods.concat(resolved.fMods)
                        lMods = lMods.concat(resolved.lMods)
                    }

                    if(type === Type.ForgeMod || type === Type.FabricMod) {
                        fMods.push(mdl)
                    } else {
                        lMods.push(mdl)
                    }
                }
            }
        }

        return { fMods, lMods }
    }

    _remapNeoForgeRuntimePath(value) {
        if(typeof value !== 'string') {
            return value
        }

        // Modern runtimes live beneath commonDir. Two replacements would nest
        // common/neoforge/<version> twice in -DlibraryDirectory and module paths.
        return value.includes(this.neoForgeCommonDir) ? value : value.replaceAll(this.commonDir, this.neoForgeCommonDir)
    }

    _remapNeoForgeJvmArgument(value, previousArg) {
        if(typeof value !== 'string') {
            return value
        }

        if(previousArg === '-cp' || previousArg === '-classpath') {
            return value
        }

        if(previousArg === '--assetsDir') {
            return value
        }

        return this._remapNeoForgeRuntimePath(value)
    }

    _constructJVMArguments113(mods, tempNativePath) {
        const args = super._constructJVMArguments113(mods, tempNativePath)
        const id = this._neoForgeId()

        const versionIndex = args.indexOf('--version')
        if(versionIndex > -1 && args[versionIndex + 1] != null) {
            args[versionIndex + 1] = id
        }

        const launcherNameIndex = args.findIndex(arg => typeof arg === 'string' && arg.startsWith('-Dminecraft.launcher.brand='))
        if(launcherNameIndex > -1) {
            args[launcherNameIndex] = '-Dminecraft.launcher.brand=KTZ-Launcher'
        }

        for(let i = 0; i < args.length; i++) {
            args[i] = this._remapNeoForgeJvmArgument(args[i], args[i - 1])
        }

        logger.info('NeoForge --version:', id)
        logger.info('NeoForge library directory:', this.neoForgeLibPath)
        return args
    }
}

module.exports = NeoForgeProcessBuilder
