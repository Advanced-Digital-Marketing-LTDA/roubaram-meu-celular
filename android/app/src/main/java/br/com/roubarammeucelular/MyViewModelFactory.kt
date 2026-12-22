package br.com.roubarammeucelular

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import br.com.roubarammeucelular.core.PhonePairing
import br.com.roubarammeucelular.feature.applications.AppFeaturesViewModel
import br.com.roubarammeucelular.feature.applications.AppGroup
import br.com.roubarammeucelular.feature.applications.AppGroupRepository
import br.com.roubarammeucelular.feature.applications.AppGroupViewModel
import br.com.roubarammeucelular.feature.network.NetworkLoggingRepository
import br.com.roubarammeucelular.feature.network.NetworkLoggingViewModel
import br.com.roubarammeucelular.feature.network.NetworkStatsViewModel
import br.com.roubarammeucelular.feature.network.NetworkViewModel
import br.com.roubarammeucelular.feature.network.OverrideApnViewModel
import br.com.roubarammeucelular.feature.network.PreferentialNetworkViewModel
import br.com.roubarammeucelular.feature.network.WifiViewModel
import br.com.roubarammeucelular.feature.pairing.PairingViewModel
import br.com.roubarammeucelular.feature.password.PasswordViewModel
import br.com.roubarammeucelular.feature.privilege.DelegatedAdminsViewModel
import br.com.roubarammeucelular.feature.privilege.DhizukuServerRepository
import br.com.roubarammeucelular.feature.privilege.DhizukuServerViewModel
import br.com.roubarammeucelular.feature.privilege.TransferOwnershipViewModel
import br.com.roubarammeucelular.feature.privilege.WorkingModesViewModel
import br.com.roubarammeucelular.feature.time_blocker.TimeBlockerRepository
import br.com.roubarammeucelular.feature.time_blocker.TimeBlockerViewModel
import br.com.roubarammeucelular.feature.time_blocker.UnlockManager
import br.com.roubarammeucelular.feature.settings.MySettings
import br.com.roubarammeucelular.feature.settings.SettingsRepository
import br.com.roubarammeucelular.feature.settings.SettingsViewModel
import br.com.roubarammeucelular.feature.system.CaCertViewModel
import br.com.roubarammeucelular.feature.system.HardwareMonitorViewModel
import br.com.roubarammeucelular.feature.system.LockTaskModeViewModel
import br.com.roubarammeucelular.feature.system.SecurityLoggingRepository
import br.com.roubarammeucelular.feature.system.SecurityLoggingViewModel
import br.com.roubarammeucelular.feature.system.SystemOptionsViewModel
import br.com.roubarammeucelular.feature.system.SystemUpdateViewModel
import br.com.roubarammeucelular.feature.system.SystemViewModel
import br.com.roubarammeucelular.feature.system.TimeViewModel
import br.com.roubarammeucelular.feature.user_restriction.UserRestrictionViewModel
import br.com.roubarammeucelular.feature.users.UsersViewModel
import br.com.roubarammeucelular.feature.work_profile.CrossProfileIntentFilterRepository
import br.com.roubarammeucelular.feature.work_profile.CrossProfileIntentFilterViewModel
import br.com.roubarammeucelular.feature.work_profile.WorkProfileViewModel
import br.com.roubarammeucelular.utils.DhizukuError
import br.com.roubarammeucelular.utils.PrivilegeStatus
import br.com.roubarammeucelular.utils.ToastChannel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlin.reflect.KClass

class MyViewModelFactory(
    val app: MyApplication, val ph: PrivilegeHelper,
    val sr: SettingsRepository, val nlRepo: NetworkLoggingRepository,
    val dsRepo: DhizukuServerRepository, val slRepo: SecurityLoggingRepository,
    val agRepo: AppGroupRepository, val cpifRepo: CrossProfileIntentFilterRepository,
    val tbRepo: TimeBlockerRepository, val um: UnlockManager,
    val agState: MutableStateFlow<List<AppGroup>>,
    val de: MutableStateFlow<DhizukuError?>, val ps: MutableStateFlow<PrivilegeStatus>,
    val ts: MutableStateFlow<MySettings.Theme>, val tc: ToastChannel,
    val phonePairing: PhonePairing
) : ViewModelProvider.Factory {
    override fun <T : ViewModel> create(modelClass: Class<T>): T {
        fun checkType(cls: KClass<*>): Boolean {
            return cls.java.isAssignableFrom(modelClass)
        }
        if (checkType(NetworkStatsViewModel::class)) {
            return NetworkStatsViewModel(app, ps) as T
        }
        if (checkType(WifiViewModel::class)) {
            return WifiViewModel(app, ph, tc, ps) as T
        }
        if (checkType(OverrideApnViewModel::class)) {
            return OverrideApnViewModel(ph, tc) as T
        }
        if (checkType(PreferentialNetworkViewModel::class)) {
            return PreferentialNetworkViewModel(app, ph, tc) as T
        }
        if (checkType(NetworkLoggingViewModel::class)) {
            return NetworkLoggingViewModel(app, ph, tc, nlRepo) as T
        }
        if (checkType(NetworkViewModel::class)) {
            return NetworkViewModel(ph, tc, ps) as T
        }

        if (checkType(DelegatedAdminsViewModel::class)) {
            return DelegatedAdminsViewModel(app, ph) as T
        }
        if (checkType(TransferOwnershipViewModel::class)) {
            return TransferOwnershipViewModel(app, ph, ps) as T
        }
        if (checkType(WorkingModesViewModel::class)) {
            return WorkingModesViewModel(app, ph, sr, ps, tc, de) as T
        }
        if (checkType(DhizukuServerViewModel::class)) {
            return DhizukuServerViewModel(app, dsRepo, sr) as T
        }

        if (checkType(SecurityLoggingViewModel::class)) {
            return SecurityLoggingViewModel(app, ph, slRepo, tc) as T
        }
        if (checkType(CaCertViewModel::class)) {
            return CaCertViewModel(app, ph, tc) as T
        }
        if (checkType(LockTaskModeViewModel::class)) {
            return LockTaskModeViewModel(app, ph, tc) as T
        }
        if (checkType(SystemOptionsViewModel::class)) {
            return SystemOptionsViewModel(app, ph, sr, ps) as T
        }
        if (checkType(SystemUpdateViewModel::class)) {
            return SystemUpdateViewModel(app, ph, tc) as T
        }
        if (checkType(HardwareMonitorViewModel::class)) {
            return HardwareMonitorViewModel(app) as T
        }
        if (checkType(TimeViewModel::class)) {
            return TimeViewModel(ph, tc) as T
        }
        if (checkType(SystemViewModel::class)) {
            return SystemViewModel(app, ph, sr, ps, tc) as T
        }

        if (checkType(AppGroupViewModel::class)) {
            return AppGroupViewModel(app, agRepo, agState) as T
        }
        if (checkType(AppFeaturesViewModel::class)) {
            return AppFeaturesViewModel(app, ph, ps, tc, sr) as T
        }

        if (checkType(WorkProfileViewModel::class)) {
            return WorkProfileViewModel(ph, ps, tc) as T
        }
        if (checkType(CrossProfileIntentFilterViewModel::class)) {
            return CrossProfileIntentFilterViewModel(app, ph, cpifRepo, tc, sr) as T
        }

        if (checkType(UserRestrictionViewModel::class)) {
            return UserRestrictionViewModel(app, ph, sr, ps, tc) as T
        }

        if (checkType(UsersViewModel::class)) {
            return UsersViewModel(app, ph, tc, sr, ps) as T
        }

        if (checkType(PasswordViewModel::class)) {
            return PasswordViewModel(app, ph, sr, ps, tc) as T
        }

        if (checkType(TimeBlockerViewModel::class)) {
            return TimeBlockerViewModel(app, ph, tbRepo, tc, ps) as T
        }

        if (checkType(SettingsViewModel::class)) {
            return SettingsViewModel(app, sr, ph, ps, tc, ts, um, tbRepo) as T
        }
        if (checkType(PairingViewModel::class)) {
            return PairingViewModel(phonePairing) as T
        }
        throw Exception("Unknown ViewModel")
    }
}
