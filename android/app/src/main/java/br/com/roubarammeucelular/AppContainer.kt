package br.com.roubarammeucelular

import br.com.roubarammeucelular.core.PairingFlow
import br.com.roubarammeucelular.core.PairingState
import br.com.roubarammeucelular.core.PairingStore
import br.com.roubarammeucelular.core.PhonePairing
import br.com.roubarammeucelular.feature.applications.AppGroupRepository
import br.com.roubarammeucelular.feature.network.NetworkLoggingRepository
import br.com.roubarammeucelular.feature.pairing.KeystoreKey
import br.com.roubarammeucelular.feature.privilege.DhizukuServerRepository
import br.com.roubarammeucelular.feature.settings.SettingsRepository
import br.com.roubarammeucelular.feature.system.SecurityLoggingRepository
import br.com.roubarammeucelular.feature.time_blocker.TimeBlockerRepository
import br.com.roubarammeucelular.feature.time_blocker.UnlockManager
import br.com.roubarammeucelular.feature.work_profile.CrossProfileIntentFilterRepository
import br.com.roubarammeucelular.utils.DhizukuError
import br.com.roubarammeucelular.utils.PrivilegeStatus
import br.com.roubarammeucelular.utils.ToastChannel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.asExecutor
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow

class AppContainer(val app: MyApplication) {
    val dbHelper = MyDbHelper(app)
    val networkLoggingRepo = NetworkLoggingRepository(dbHelper)
    val securityLoggingRepo = SecurityLoggingRepository(dbHelper)
    val appGroupRepo = AppGroupRepository(dbHelper)
    val dhizukuServerRepo = DhizukuServerRepository(dbHelper)
    val cpifRepo = CrossProfileIntentFilterRepository(dbHelper)
    val timeBlockerRepo = TimeBlockerRepository(dbHelper)
    val unlockManager = UnlockManager(app.filesDir.resolve("time_blocker_unlock.json"))
    val settingsRepo = SettingsRepository(app.filesDir.resolve("settings.json"))
    val dhizukuErrorState = MutableStateFlow<DhizukuError?>(null)
    val privilegeHelper = PrivilegeHelper(
        app, settingsRepo.data.privilege.dhizuku, dhizukuErrorState
    )
    val pairingState = MutableStateFlow<PairingState>(PairingState.Scanning)
    val pairingFlow by lazy {
        PairingFlow(
            PhonePairing(PairingStore(app.noBackupFilesDir), KeystoreKey::create), Dispatchers.IO.asExecutor(),
            log = { CrashLogger.log(it) }, show = { pairingState.value = it }
        )
    }
    val privilegeState = MutableStateFlow(PrivilegeStatus())
    val appGroupsState = MutableStateFlow(appGroupRepo.getAppGroups())
    val chosenPackage = Channel<String>(1, BufferOverflow.DROP_LATEST)
    val themeState = MutableStateFlow(settingsRepo.data.theme)
    val toastChannel = ToastChannel(app)
    val viewModelFactory = MyViewModelFactory(
        app, privilegeHelper, settingsRepo, networkLoggingRepo, dhizukuServerRepo,
        securityLoggingRepo, appGroupRepo, cpifRepo, timeBlockerRepo, unlockManager,
        appGroupsState, dhizukuErrorState, privilegeState, themeState, toastChannel
    )
}
