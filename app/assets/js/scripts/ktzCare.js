// UI state lives only for the active launch. Only static advice and codes may be copied.
;(() => {
    const { preferences } = require('./assets/js/preferences')
    const { classify, lastDiagnosis, metrics } = require('./assets/js/diagnosis')
    const id = name => document.getElementById(name)
    const locale = ktzSupportLanguage()
    const index = {ko_KR: 0, en_US: 1, ja_JP: 2}[locale] || 0
    const labels = {
        session: '인증|Sign in|認証', java: 'Java', files: '파일 검사|Files|ファイル', pack: '모드팩|Pack|パック',
        loader: '모드 로더|Mod loader|モッドローダー', launch: '실행|Launch|起動', cancel: '취소|Cancel|中止',
        preload: '사전 업데이트|Pre-update|事前更新', preparing: '다운로드 준비 중|Preparing download|ダウンロード準備中',
        ready: '모드팩 준비 완료! 게임은 실행하지 않았어요.|Pack ready. Minecraft was not started.|パックを更新しました。ゲームは起動していません。',
        interrupted: '다운로드를 멈췄어요. 다음 시도에서 이어받아요.|Paused. Retry to resume.|中止しました。次回は続きからダウンロードします。',
        diagnose: '최근 게임 로그 진단|Check recent game log|最新ログを診断',
        preferences: '개인 설정 백업|Personal settings|個人設定のバックアップ',
        about: '음성채팅·외형 숨김·키 설정·셰이더 등을 이 PC에 서버별로 저장해요. 종류별로 최근 5개를 보관해요.|Voice, appearance, key binds and shaders stay on this PC. Five backups per type and server.|音声・外見・キー・シェーダー設定をこのPCにサーバー別、種類ごとに5件まで保存します。',
        manual: '직접 저장|Manual|手動', auto: '실행 전|Automatic|自動', undo: '복원 전|Before restore|復元前',
        backup: '지금 백업|Back up now|今すぐ保存', restore: '선택한 설정 복원|Restore selected|選択して復元',
        restoreAsk: '현재 설정을 백업한 후 선택한 시점으로 복원할까요?|Save current settings and restore this backup?|現在の設定を保存してから復元しますか？',
        saved: '설정을 백업했어요.|Settings saved.|設定を保存しました。', restored: '복원했어요. 다음 실행부터 적용돼요.|Restored for next launch.|次の起動から反映されます。',
        noFile: '저장할 설정이 없어요.|No settings found.|保存する設定がありません。', empty: '아직 백업이 없어요.|No backups yet.|バックアップなし',
        saveError: '설정 파일과 폴더 권한을 확인해 주세요.|Check settings files and permissions.|設定ファイルと権限を確認してください。',
        close: '닫기|Close|閉じる', login: '다시 로그인|Sign in again|再ログイン', retry: '다시 시도|Retry|再試行',
        logs: '로그 폴더|Log folder|ログを開く', copy: '진단 복사|Copy report|診断をコピー',
        copied: '계정과 경로를 제외한 진단을 복사했어요.|Copied without accounts or paths.|アカウントとパスを除いてコピーしました。',
        noLog: '최근 게임 로그를 찾지 못했어요.|No recent game log.|最新ログがありません。',
        clear: '최근 로그에서 알려진 오류를 찾지 못했어요.|No known error in the recent log.|最新ログに既知のエラーはありません。',
        refresh: '로그인 확인 필요 · 다시 로그인해 주세요.|Please sign in again.|再ログインしてください。',
        appRetry: '런처 업데이트 실패 · 재시도|Update failed · Retry|更新失敗・再試行',
        app: '런처 업데이트|Launcher update|ランチャー更新',
        'KTZ-1001': '메모리 부족;다른 앱을 닫고 설정에서 Java 메모리 할당량을 확인해 주세요.|Low memory;Close other apps and review the Java memory limit.|メモリ不足;他のアプリを閉じ、Javaのメモリ設定を確認してください。',
        'KTZ-1002': 'Java 또는 모드 로더 준비 실패;설정에서 서버에 맞는 Java를 확인하고 다시 시도해 주세요.|Java or mod loader failed;Check the Java version in Settings and retry.|Java・モッドローダーの準備失敗;設定でJavaのバージョンを確認してください。',
        'KTZ-1003': '로그인 세션 확인 필요;네트워크를 확인하고 다시 시도하세요. 반복되면 Microsoft로 다시 로그인해 주세요.|Session needs attention;Check your connection, retry or sign in again with Microsoft.|認証エラー;通信を確認し、再試行または再ログインしてください。',
        'KTZ-1004': '모드 호환 문제 가능성;개인 추가 모드를 확인하고 라이브러리에서 팩 검사 / 복구를 진행해 주세요.|Possible mod conflict;Check custom mods and repair the pack in Library.|Mod競合の可能性;追加Modを確認し、ライブラリから修復してください。',
        'KTZ-1005': '저장 공간 부족;게임이 설치된 드라이브에 여유 공간을 확보한 뒤 다시 시도하세요.|Disk full;Free space on the game drive and retry.|容量不足;空き容量を確保してください。',
        'KTZ-1006': '파일 검증 실패;손상된 파일은 적용하지 않았어요. 다시 내려받아 주세요.|File verification failed;Retry to download a verified copy.|検証失敗;再ダウンロードしてください。',
        'KTZ-1007': '리소스팩 다운로드 실패;다시 접속해 보세요. 여러 명이 겪는다면 운영자에게 알려주세요.|Resource pack failed;Reconnect or tell staff if others are affected.|リソースパック失敗;再接続し、続く場合は運営に連絡してください。',
        'KTZ-1008': '다운로드 연결 문제;연결을 확인한 뒤 다시 시도하면 이어받을 수 있어요.|Download interrupted;Check your connection and retry to resume.|ダウンロード中断;接続を確認し再試行してください。',
        'KTZ-1009': '파일 접근 실패;게임을 완전히 종료하고 폴더 쓰기 권한을 확인해 주세요.|File access failed;Close the game and check folder permissions.|アクセス失敗;ゲームを閉じて書き込み権限を確認してください。',
        'KTZ-1099': '실행을 완료하지 못했어요;진단을 복사하고 최근 로그의 오류를 확인해 주세요.|Could not finish;Copy the report and review the latest error in the game log.|処理失敗;診断をコピーし、最新ログを確認してください。'
    }
    const t = key => labels[key]?.split('|')[index] || labels[key]?.split('|')[0] || key
    const toast = message => window.ktzShell.toast(t(message))
    for(const node of document.querySelectorAll('[data-care]')) node.textContent = t(node.dataset.care)

    let job = null
    let diagnosis = null
    let forceSession = false
    const idle = () => !job && (!window.ktzLaunchState || window.ktzLaunchState === 'idle')
    const config = () => preferences(ConfigManager, ConfigManager.getSelectedServer())
    function refreshBackups(){
        const list = id('ktzSnapshots')
        list.setAttribute('aria-label', t('preferences'))
        list.replaceChildren()
        try {
            for(const key of config().list()){
                const time = new Date(Number(key.slice(0, 13))).toLocaleString(locale.replace('_', '-'))
                list.add(new Option(time + '   ·   ' + t(key.split('-').at(-1).split('.')[0]), key))
            }
        } catch(_err) {
            list.add(new Option(t('saveError'), ''))
        }
        if(!list.options.length) list.add(new Option(t('empty'), ''))
        id('ktzRestore').disabled = !idle() || !list.value
        id('ktzBackup').disabled = !idle()
    }
    id('ktzBackup').onclick = () => {
        if(!idle()) return
        try {
            toast(config().backup() ? 'saved' : 'noFile')
            refreshBackups()
        } catch(_err) { toast('saveError') }
    }
    id('ktzRestore').onclick = () => {
        if(!idle() || !confirm(t('restoreAsk'))) return
        try {
            config().restore(id('ktzSnapshots').value)
            refreshBackups()
            toast('restored')
        } catch(_err) { toast('saveError') }
    }
    function snapshot(){
        try { config().backup('auto') } catch(_err) { toast('saveError') }
    }
    document.addEventListener('ktz:launch-state', () => {
        id('ktzPreload').disabled = !idle()
        id('ktzHeaderAccount').disabled = window.ktzLaunchState === 'starting'
        if(getCurrentView() === VIEWS.support) refreshBackups()
    })

    const hooks = {
        cancel(handler){
            id('ktzCancelSlot').hidden = !handler
            id('ktzCancelDownload').onclick = handler
            id('ktzSpeed').hidden = !handler
            id('ktzSpeed').textContent = ''
            if(!handler && job) indefinite()
        },
        progress(info){
            id('ktzSpeed').textContent = metrics(info)
            if(info.total > 0) setDownloadPercentage(Math.min(99, Math.floor(info.transferred * 100 / info.total)))
        }
    }
    function indefinite(){
        id('launch_progress').removeAttribute('value')
        id('launch_progress_label').textContent = '···'
        remote.getCurrentWindow().setProgressBar(2)
    }
    function stage(current){
        job.stage = current
        indefinite()
        const steps = job.preload ? ['files', 'pack'] : ['session', 'java', 'files', 'pack', 'loader', 'launch']
        if(!job.preload && job.neo === false) steps.splice(4, 1)
        const phases = id('ktzPhases')
        phases.hidden = false
        phases.replaceChildren()
        for(const [n, name] of steps.entries()){
            const el = document.createElement('span')
            el.textContent = t(name)
            el.dataset.state = current === name ? 'active' : n < steps.indexOf(current) ? 'done' : 'next'
            phases.append(el)
        }
        setLaunchDetails(t(current) + ' …')
    }
    function start(preload){
        job = {preload, user: ConfigManager.getSelectedAccount(), id: ConfigManager.getSelectedServer(), dir: ConfigManager.getInstanceDirectory()}
        toggleLaunchArea(true)
        stage(preload ? 'files' : 'session')
    }
    function server(){
        if(job.id !== ConfigManager.getSelectedServer() || job.dir !== ConfigManager.getInstanceDirectory()) throw new Error('Server changed')
        return job.id
    }
    async function session(){
        server()
        if(!job.user || job.user !== ConfigManager.getSelectedAccount() ||
            !await AuthManager.validateSelected({forLaunch: true, force: forceSession}) ||
            job.user !== ConfigManager.getSelectedAccount()) throw new Error('INVALID_SESSION')
        forceSession = false
    }
    function reset(){
        job = null
        id('ktzPhases').hidden = true
        hooks.cancel(null)
    }
    function stop(){
        reset()
        window.ktzUnlockLaunch()
    }
    async function preload(){
        if(!idle() || !await window.ktzShell.navigate('home') || !window.ktzLockPreload()) return
        try {
            start(true)
            await dlAsync(false)
        } catch(err) { fail(err) }
    }
    id('ktzPreload').onclick = preload
    function complete(){
        stop()
        toast('ready')
    }

    const dialog = id('ktzDiagnosis')
    function show(code, wasPreload = false){
        diagnosis = code
        const [title, hint] = t(code).split(';')
        id('ktzProblemCode').textContent = code
        id('ktzProblemTitle').textContent = title
        id('ktzAdvice').textContent = hint
        id('ktzSignIn').hidden = code !== 'KTZ-1003' || !idle()
        id('ktzRetry').hidden = !idle()
        id('ktzRetry').onclick = async () => {
            dialog.close()
            if(!idle()) return
            if(code === 'KTZ-1003') forceSession = true
            if(wasPreload) await preload()
            else if(await window.ktzShell.navigate('home')) id('launch_button').click()
        }
        if(!dialog.open) dialog.showModal()
    }
    function fail(err){
        const previous = job
        stop()
        if(err?.code === 'KTZ_CANCEL') return toast('interrupted')
        const code = classify(err) || (['java', 'loader'].includes(previous?.stage) ? 'KTZ-1002' : 'KTZ-1099')
        console.warn('[KTZ] Preparation failed', code, previous?.stage)
        show(code, previous?.preload)
    }
    function monitor(child){
        reset()
        let detected = null
        let tail = ''
        const examine = data => {
            const text = tail + data.toString().slice(-16384)
            tail = text.slice(-80)
            detected = classify(text) || detected
            if(detected === 'KTZ-1003') forceSession = true
            if(detected) diagnosis = detected
        }
        child.stdout?.on('data', examine)
        child.stderr?.on('data', examine)
        child.once('error', err => show(classify(err) || 'KTZ-1099'))
        child.once('close', status => {
            tail = ''
            if(status && idle() && !dialog.open) show(detected || 'KTZ-1099')
        })
    }
    id('ktzDismiss').onclick = () => dialog.close()
    id('ktzSignIn').onclick = () => {
        dialog.close()
        if(!idle()) return
        loginOptionsViewOnLoginSuccess = VIEWS.landing
        loginOptionsViewOnLoginCancel = VIEWS.loginOptions
        loginOptionsViewOnCancel = getCurrentView()
        loginOptionsViewCancelHandler = null
        loginOptionsCancelEnabled(true)
        switchView(getCurrentView(), VIEWS.loginOptions)
    }
    id('ktzCopySafe').onclick = () => {
        require('electron').clipboard.writeText(ktzGetSupportInfo())
        id('ktzAdvice').textContent = t('copied')
    }
    id('ktzGameLog').onclick = () => {
        dialog.close()
        id('ktzOpenGameLogs').click()
    }
    id('ktzLastLog').onclick = async () => {
        try {
            const file = require('path').join(ConfigManager.getInstanceDirectory(), ConfigManager.getSelectedServer(), 'logs', 'latest.log')
            const code = await lastDiagnosis(file)
            if(code) show(code)
            else toast('clear')
        } catch(_err) { toast('noLog') }
    }

    function updater(event, info){
        const button = id('ktzAppTransfer')
        const failed = event === 'realerror'
        button.hidden = !failed && event !== 'download-progress'
        if(button.hidden) return
        const title = failed ? t('appRetry') : t('app') + '  ' + Math.floor(info.percent) + '%'
        const retry = () => ipcRenderer.send('autoUpdateAction', 'checkForUpdate')
        button.disabled = !failed
        button.textContent = failed ? title : title + '  ·  ' + metrics(info)
        button.onclick = failed ? retry : null
        settingsUpdateButtonStatus(title, !failed, failed ? retry : undefined)
    }
    window.ktzCare = {
        start, stage, session, server, snapshot, hooks, complete, fail, monitor, stop, updater, refreshBackups,
        busy: () => !!job, code: () => diagnosis, sessionWarning: () => toast('refresh'),
        loader: neo => { job.neo = neo }
    }
})()
