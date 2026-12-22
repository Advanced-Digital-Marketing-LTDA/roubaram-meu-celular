package br.com.roubarammeucelular.ui.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavBackStack
import androidx.navigation3.runtime.NavKey
import androidx.navigation3.runtime.entryProvider
import br.com.roubarammeucelular.AppContainer
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.feature.applications.AppChooserFilter
import br.com.roubarammeucelular.feature.applications.AppChooserMode
import br.com.roubarammeucelular.feature.applications.AppChooserScreen
import br.com.roubarammeucelular.feature.applications.AppChooserViewModel
import br.com.roubarammeucelular.feature.applications.AppDetailsViewModel
import br.com.roubarammeucelular.feature.applications.AppFeaturesViewModel
import br.com.roubarammeucelular.feature.applications.AppFilterState
import br.com.roubarammeucelular.feature.applications.AppGroupsScreen
import br.com.roubarammeucelular.feature.applications.AppPermissionsManagerScreen
import br.com.roubarammeucelular.feature.applications.ApplicationDetailsScreen
import br.com.roubarammeucelular.feature.applications.ApplicationsFeaturesScreen
import br.com.roubarammeucelular.feature.applications.ClearAppStorageScreen
import br.com.roubarammeucelular.feature.applications.CredentialManagerPolicyScreen
import br.com.roubarammeucelular.feature.applications.EditAppGroupScreen
import br.com.roubarammeucelular.feature.applications.EnableSystemAppScreen
import br.com.roubarammeucelular.feature.applications.InstallExistingAppScreen
import br.com.roubarammeucelular.feature.applications.ManagedConfigurationBooleanEditorScreen
import br.com.roubarammeucelular.feature.applications.ManagedConfigurationListEditorScreen
import br.com.roubarammeucelular.feature.applications.ManagedConfigurationScreen
import br.com.roubarammeucelular.feature.applications.ManagedConfigurationValueEditorScreen
import br.com.roubarammeucelular.feature.applications.ManagedConfigurationViewModel
import br.com.roubarammeucelular.feature.applications.PackageFunctionScreen
import br.com.roubarammeucelular.feature.applications.PermissionDetailScreen
import br.com.roubarammeucelular.feature.applications.PermissionManagerScreen
import br.com.roubarammeucelular.feature.applications.PermittedAsAndImPackagesScreen
import br.com.roubarammeucelular.feature.applications.SetDefaultDialerScreen
import br.com.roubarammeucelular.feature.applications.UninstallAppScreen
import br.com.roubarammeucelular.feature.network.AddApnSettingScreen
import br.com.roubarammeucelular.feature.network.AddPreferentialNetworkServiceConfigScreen
import br.com.roubarammeucelular.feature.network.AlwaysOnVpnPackageScreen
import br.com.roubarammeucelular.feature.network.NetworkLoggingScreen
import br.com.roubarammeucelular.feature.network.NetworkOptionsScreen
import br.com.roubarammeucelular.feature.network.NetworkScreen
import br.com.roubarammeucelular.feature.network.NetworkStatsScreen
import br.com.roubarammeucelular.feature.network.NetworkStatsViewerScreen
import br.com.roubarammeucelular.feature.network.OverrideApnScreen
import br.com.roubarammeucelular.feature.network.PreferentialNetworkServiceScreen
import br.com.roubarammeucelular.feature.network.PrivateDnsScreen
import br.com.roubarammeucelular.feature.network.RecommendedGlobalProxyScreen
import br.com.roubarammeucelular.feature.network.UpdateNetworkScreen
import br.com.roubarammeucelular.feature.network.WifiScreen
import br.com.roubarammeucelular.feature.network.WifiSecurityLevelScreen
import br.com.roubarammeucelular.feature.network.WifiSsidPolicyScreen
import br.com.roubarammeucelular.feature.password.KeyguardDisabledFeaturesScreen
import br.com.roubarammeucelular.feature.password.PasswordInfoScreen
import br.com.roubarammeucelular.feature.password.PasswordScreen
import br.com.roubarammeucelular.feature.password.RequiredPasswordComplexityScreen
import br.com.roubarammeucelular.feature.password.RequiredPasswordQualityScreen
import br.com.roubarammeucelular.feature.password.ResetPasswordScreen
import br.com.roubarammeucelular.feature.password.ResetPasswordTokenScreen
import br.com.roubarammeucelular.feature.privilege.AddDelegatedAdminScreen
import br.com.roubarammeucelular.feature.privilege.DelegatedAdminsScreen
import br.com.roubarammeucelular.feature.pairing.PairingScreen
import br.com.roubarammeucelular.feature.privilege.DhizukuServerSettingsScreen
import br.com.roubarammeucelular.feature.privilege.TransferOwnershipScreen
import br.com.roubarammeucelular.feature.privilege.WorkModesScreen
import br.com.roubarammeucelular.feature.settings.AboutScreen
import br.com.roubarammeucelular.feature.settings.ApiSettings
import br.com.roubarammeucelular.feature.settings.AppLockSettingsScreen
import br.com.roubarammeucelular.feature.settings.AppearanceScreen
import br.com.roubarammeucelular.feature.settings.ExportSettingsScreen
import br.com.roubarammeucelular.feature.settings.ImportSettingsScreen
import br.com.roubarammeucelular.feature.settings.NotificationsScreen
import br.com.roubarammeucelular.feature.settings.SettingsOptionsScreen
import br.com.roubarammeucelular.feature.settings.SettingsScreen
import br.com.roubarammeucelular.feature.settings.SettingsSyncScreen
import br.com.roubarammeucelular.feature.settings.SettingsViewModel
import br.com.roubarammeucelular.feature.settings.ShortcutSettingsScreen
import br.com.roubarammeucelular.feature.system.CaCertScreen
import br.com.roubarammeucelular.feature.system.ContentProtectionPolicyScreen
import br.com.roubarammeucelular.feature.system.DefaultInputMethodScreen
import br.com.roubarammeucelular.feature.system.DeviceInfoScreen
import br.com.roubarammeucelular.feature.system.DisableAccountManagementScreen
import br.com.roubarammeucelular.feature.system.FrpPolicyScreen
import br.com.roubarammeucelular.feature.system.HardwareMonitorScreen
import br.com.roubarammeucelular.feature.system.KeyguardScreen
import br.com.roubarammeucelular.feature.system.LockScreenInfoScreen
import br.com.roubarammeucelular.feature.system.LockTaskModeScreen
import br.com.roubarammeucelular.feature.system.MtePolicyScreen
import br.com.roubarammeucelular.feature.system.NearbyStreamingPolicyScreen
import br.com.roubarammeucelular.feature.system.PermissionPolicyScreen
import br.com.roubarammeucelular.feature.system.SecurityLoggingScreen
import br.com.roubarammeucelular.feature.system.SupportMessageScreen
import br.com.roubarammeucelular.feature.system.SystemOptionsScreen
import br.com.roubarammeucelular.feature.system.SystemScreen
import br.com.roubarammeucelular.feature.system.SystemUpdateScreen
import br.com.roubarammeucelular.feature.system.TimeScreen
import br.com.roubarammeucelular.feature.system.WipeDataScreen
import br.com.roubarammeucelular.feature.time_blocker.TimeBlockerEditScreen
import br.com.roubarammeucelular.feature.time_blocker.TimeBlockerScreen
import br.com.roubarammeucelular.feature.user_restriction.UserRestrictionEditorScreen
import br.com.roubarammeucelular.feature.user_restriction.UserRestrictionOptionsScreen
import br.com.roubarammeucelular.feature.user_restriction.UserRestrictionScreen
import br.com.roubarammeucelular.feature.users.AffiliationIdScreen
import br.com.roubarammeucelular.feature.users.ChangeUsernameScreen
import br.com.roubarammeucelular.feature.users.CreateUserScreen
import br.com.roubarammeucelular.feature.users.UserInfoScreen
import br.com.roubarammeucelular.feature.users.UserOperationScreen
import br.com.roubarammeucelular.feature.users.UserSessionMessageScreen
import br.com.roubarammeucelular.feature.users.UsersOptionsScreen
import br.com.roubarammeucelular.feature.users.UsersScreen
import br.com.roubarammeucelular.feature.work_profile.AddCrossProfileIntentFilterScreen
import br.com.roubarammeucelular.feature.work_profile.CreateWorkProfileScreen
import br.com.roubarammeucelular.feature.work_profile.CrossProfileIntentFilterPresetsScreen
import br.com.roubarammeucelular.feature.work_profile.CrossProfileIntentFilterScreen
import br.com.roubarammeucelular.feature.work_profile.DeleteWorkProfileScreen
import br.com.roubarammeucelular.feature.work_profile.SuspendPersonalAppScreen
import br.com.roubarammeucelular.feature.work_profile.WorkProfileScreen
import br.com.roubarammeucelular.ui.screen.HomeScreen
import br.com.roubarammeucelular.utils.viewModelFactory

/**
 * Nav3 provides a frequently-changing content key factory, which has broken our app several times,
 * so I prefer to use a custom and stable content key factory.
 */
inline fun <reified K: Destination> EntryProviderScope<Destination>.myEntry(
    metadata: Map<String, Any> = emptyMap(), noinline content: @Composable ((K) -> Unit)
) {
    entry({ it::class.qualifiedName!! }, metadata, content)
}

@Suppress("NewApi")
fun myEntryProvider(
    backstack: NavBackStack<NavKey>, appChooserVm: AppChooserViewModel,
    container: AppContainer
) = entryProvider {
    fun navigate(dest: Destination) {
        backstack += dest
    }

    fun navigateUp() {
        if (backstack.size > 1) backstack.removeLastOrNull()
    }

    fun navigateToAppGroups() {
        navigate(Destination.AppGroups)
    }

    fun navigateAndPopAll(dest: Destination) {
        navigate(dest)
        repeat(backstack.size - 1) {
            backstack.removeFirstOrNull()
        }
    }

    fun choosePackage() {
        navigate(Destination.ApplicationsList(AppChooserMode.Choose))
    }

    fun chooseSinglePackage() {
        navigate(Destination.ApplicationsList(AppChooserMode.SingleChoose))
    }

    myEntry<Destination.Home> {
        HomeScreen(
            container.privilegeState, ::navigate
        )
    }
    myEntry<Destination.WorkingModes> {
        WorkModesScreen(viewModel(factory = container.viewModelFactory), it, ::navigateUp, {
            navigateAndPopAll(Destination.Home)
        }, {
            navigateAndPopAll(Destination.WorkingModes(false))
        }, ::navigate)
    }
    myEntry<Destination.DhizukuServerSettings> {
        DhizukuServerSettingsScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }

    myEntry<Destination.DelegatedAdmins> {
        DelegatedAdminsScreen(
            viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate
        )
    }
    myEntry<Destination.DelegatedAdminDetails>(
        metadata = navParentKey<Destination.DelegatedAdmins>()
    ) {
        AddDelegatedAdminScreen(
            viewModel(), container.chosenPackage, ::chooseSinglePackage, ::navigateUp
        )
    }
    myEntry<Destination.DeviceInfo>(
        metadata = navParentKey<Destination.System>()
    ) {
        DeviceInfoScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.LockScreenInfo>(
        metadata = navParentKey<Destination.System>()
    ) {
        LockScreenInfoScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.SupportMessage>(
        metadata = navParentKey<Destination.System>()
    ) {
        SupportMessageScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.TransferOwnership> {
        TransferOwnershipScreen(
            viewModel(factory = container.viewModelFactory), ::navigateUp
        ) {
            navigate(Destination.WorkingModes(false))
            while (backstack.size > 1) {
                backstack.removeFirstOrNull()
            }
        }
    }

    myEntry<Destination.System> {
        SystemScreen(viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate)
    }
    myEntry<Destination.SystemOptions> {
        SystemOptionsScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }
    myEntry<Destination.Keyguard>(
        metadata = navParentKey<Destination.System>()
    ) {
        KeyguardScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.HardwareMonitor> {
        HardwareMonitorScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }
    myEntry<Destination.DefaultInputMethod>(
        metadata = navParentKey<Destination.System>()
    ) {
        DefaultInputMethodScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.Time> {
        TimeScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }
    myEntry<Destination.ContentProtectionPolicy>(
        metadata = navParentKey<Destination.System>()
    ) {
        ContentProtectionPolicyScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.PermissionPolicy>(
        metadata = navParentKey<Destination.System>()
    ) {
        PermissionPolicyScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.MtePolicy>(
        metadata = navParentKey<Destination.System>()
    ) {
        MtePolicyScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.NearbyStreamingPolicy>(
        metadata = navParentKey<Destination.System>()
    ) {
        NearbyStreamingPolicyScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.LockTaskMode> {
        LockTaskModeScreen(
            viewModel(factory = container.viewModelFactory),
            container.chosenPackage, ::chooseSinglePackage, ::choosePackage, ::navigateUp
        )
    }
    myEntry<Destination.CaCert> {
        CaCertScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }
    myEntry<Destination.SecurityLogging> {
        SecurityLoggingScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }
    myEntry<Destination.DisableAccountManagement>(
        metadata = navParentKey<Destination.System>()
    ) {
        DisableAccountManagementScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.SystemUpdate> {
        SystemUpdateScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }
    myEntry<Destination.FrpPolicy>(
        metadata = navParentKey<Destination.System>()
    ) {
        FrpPolicyScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.WipeData>(
        metadata = navParentKey<Destination.System>()
    ) { WipeDataScreen(viewModel(), ::navigateUp) }

    myEntry<Destination.Network> {
        NetworkScreen(viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate)
    }
    myEntry<Destination.WiFi> {
        WifiScreen(
            viewModel(factory = container.viewModelFactory),
            ::navigate, ::navigateUp
        )
    }
    myEntry<Destination.UpdateNetwork>(
        metadata = navParentKey<Destination.WiFi>()
    ) {
        UpdateNetworkScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.WifiSecurityLevel>(
        metadata = navParentKey<Destination.WiFi>()
    ) {
        WifiSecurityLevelScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.WifiSsidPolicy>(
        metadata = navParentKey<Destination.WiFi>()
    ) {
        WifiSsidPolicyScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.NetworkOptions>(
        metadata = navParentKey<Destination.Network>()
    ) {
        NetworkOptionsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.NetworkStats> {
        NetworkStatsScreen(
            viewModel(factory = container.viewModelFactory),
            ::chooseSinglePackage, container.chosenPackage, ::navigateUp
        ) {
            navigate(Destination.NetworkStatsViewer)
        }
    }
    myEntry<Destination.NetworkStatsViewer>(
        metadata = navParentKey<Destination.NetworkStats>()
    ) {
        NetworkStatsViewerScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.PrivateDns>(
        metadata = navParentKey<Destination.Network>()
    ) {
        PrivateDnsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.AlwaysOnVpnPackage>(
        metadata = navParentKey<Destination.Network>()
    ) {
        AlwaysOnVpnPackageScreen(
            viewModel(), container.chosenPackage, ::chooseSinglePackage, ::navigateUp
        )
    }
    myEntry<Destination.RecommendedGlobalProxy>(
        metadata = navParentKey<Destination.Network>()
    ) {
        RecommendedGlobalProxyScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.NetworkLogging> {
        NetworkLoggingScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }
    //entry<Destination.WifiAuthKeypair> { WifiAuthKeypairScreen(::navigateUp) }
    myEntry<Destination.PreferentialNetworkService> {
        PreferentialNetworkServiceScreen(
            viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate
        )
    }
    myEntry<Destination.AddPreferentialNetworkServiceConfig>(
        metadata = navParentKey<Destination.PreferentialNetworkService>()
    ) {
        AddPreferentialNetworkServiceConfigScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.OverrideApn> {
        OverrideApnScreen(
            viewModel(factory = container.viewModelFactory), ::navigateUp
        ) { navigate(Destination.AddApnSetting) }
    }
    myEntry<Destination.AddApnSetting>(
        metadata = navParentKey<Destination.OverrideApn>()
    ) {
        AddApnSettingScreen(viewModel(), ::navigateUp)
    }

    myEntry<Destination.WorkProfile> {
        WorkProfileScreen(viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate)
    }
    myEntry<Destination.CreateWorkProfile> {
        CreateWorkProfileScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.SuspendPersonalApp>(
        metadata = navParentKey<Destination.WorkProfile>()
    ) {
        SuspendPersonalAppScreen(
            viewModel(), ::navigateUp
        )
    }
    myEntry<Destination.CrossProfileIntentFilter> {
        CrossProfileIntentFilterScreen(
            viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate
        )
    }
    myEntry<Destination.AddCrossProfileIntentFilter>(
        metadata = navParentKey<Destination.CrossProfileIntentFilter>()
    ) {
        AddCrossProfileIntentFilterScreen(it, viewModel(), ::navigateUp)
    }
    myEntry<Destination.CrossProfileIntentFilterPresets>(
        metadata = navParentKey<Destination.CrossProfileIntentFilter>()
    ) {
        CrossProfileIntentFilterPresetsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.DeleteWorkProfile>(
        metadata = navParentKey<Destination.WorkProfile>()
    ) {
        DeleteWorkProfileScreen(viewModel(), ::navigateUp)
    }

    myEntry<Destination.ApplicationsList> { params ->
        AppChooserScreen(
            params, appChooserVm
        ) { name ->
            if (params.mode == AppChooserMode.ListView) {
                if (name != null) {
                    navigate(Destination.ApplicationDetails(name))
                } else {
                    navigateUp()
                }
            } else {
                if (name != null) container.chosenPackage.trySend(name)
                navigateUp()
            }
        }
    }

    myEntry<Destination.ApplicationFeatures> {
        ApplicationsFeaturesScreen(
            viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate
        )
    }
    myEntry<Destination.ApplicationDetails> {
        ApplicationDetailsScreen(
            viewModel(
                factory = viewModelFactory {
                    AppDetailsViewModel(
                        it.packageName, container.app, container.privilegeHelper,
                        container.privilegeState, container.toastChannel
                    )
                }
            ), ::navigateUp, ::navigate
        )
    }
    myEntry<Destination.Suspend>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PackageFunctionScreen(
            R.string.suspend, vm.suspendedPackages, vm::getSuspendedPackages,
            vm::setPackageSuspended, ::navigateUp, container.chosenPackage, ::choosePackage,
            ::navigateToAppGroups, container.appGroupsState, R.string.info_suspend_app,
            vm.allPackagesState, vm::getAllPackages,
            vm.isDefaultSwitchView(), vm::saveSwitchViewSetting
        )
    }
    myEntry<Destination.Hide>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PackageFunctionScreen(
            R.string.hide, vm.hiddenPackages, vm::getHiddenPackages, vm::setPackageHidden,
            ::navigateUp, container.chosenPackage, ::choosePackage, ::navigateToAppGroups,
            container.appGroupsState, null, vm.allPackagesState, vm::getAllPackages,
            vm.isDefaultSwitchView(), vm::saveSwitchViewSetting
        )
    }
    myEntry<Destination.BlockUninstall>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PackageFunctionScreen(
            R.string.block_uninstall, vm.ubPackages, vm::getUbPackages, vm::setPackageUb,
            ::navigateUp, container.chosenPackage, ::choosePackage, ::navigateToAppGroups,
            container.appGroupsState, null, vm.allPackagesState, vm::getAllPackages,
            vm.isDefaultSwitchView(), vm::saveSwitchViewSetting
        )
    }
    myEntry<Destination.DisableUserControl>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PackageFunctionScreen(
            R.string.disable_user_control, vm.ucdPackages, vm::getUcdPackages,
            vm::setPackageUcd, ::navigateUp, container.chosenPackage, ::choosePackage,
            ::navigateToAppGroups, container.appGroupsState, R.string.info_disable_user_control,
            vm.allPackagesState, vm::getAllPackages,
            vm.isDefaultSwitchView(), vm::saveSwitchViewSetting
        )
    }
    myEntry<Destination.AppPermissionsManager>(
        metadata = navParentKey<Destination.ApplicationDetails>()
    ) {
        AppPermissionsManagerScreen(
            viewModel(), ::navigateUp
        )
    }
    myEntry<Destination.PermissionManager>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        PermissionManagerScreen(viewModel(), ::navigate, ::navigateUp)
    }
    myEntry<Destination.PermissionDetail>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        PermissionDetailScreen(
            viewModel(), ::navigateUp
        )
    }
    myEntry<Destination.DisableMeteredData>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PackageFunctionScreen(
            R.string.disable_metered_data, vm.mddPackages, vm::getMddPackages,
            vm::setPackageMdd, ::navigateUp, container.chosenPackage, ::choosePackage,
            ::navigateToAppGroups, container.appGroupsState, null,
            vm.allPackagesState, vm::getAllPackages,
            vm.isDefaultSwitchView(), vm::saveSwitchViewSetting,
            AppChooserFilter(usesInternet = true)
        )
    }
    myEntry<Destination.ClearAppStorage>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        ClearAppStorageScreen(
            viewModel(), container.chosenPackage, ::chooseSinglePackage, ::navigateUp
        )
    }
    myEntry<Destination.UninstallApp>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        UninstallAppScreen(
            vm, container.chosenPackage, ::chooseSinglePackage, ::navigateUp
        )
    }
    myEntry<Destination.KeepUninstalledPackages>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PackageFunctionScreen(
            R.string.keep_uninstalled_packages, vm.kuPackages, vm::getKuPackages,
            vm::setPackageKu, ::navigateUp, container.chosenPackage, ::choosePackage,
            ::navigateToAppGroups, container.appGroupsState, R.string.info_keep_uninstalled_apps,
            vm.allPackagesState, vm::getAllPackages,
            vm.isDefaultSwitchView(), vm::saveSwitchViewSetting
        )
    }
    myEntry<Destination.InstallExistingApp>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        InstallExistingAppScreen(
            vm, container.chosenPackage, ::chooseSinglePackage, ::navigateUp
        )
    }
    myEntry<Destination.CrossProfilePackages>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PackageFunctionScreen(
            R.string.cross_profile_apps, vm.cpPackages,
            vm::getCpPackages, vm::setPackageCp, ::navigateUp, container.chosenPackage,
            ::choosePackage, ::navigateToAppGroups, container.appGroupsState, null,
            vm.allPackagesState, vm::getAllPackages,
            vm.isDefaultSwitchView(), vm::saveSwitchViewSetting
        )
    }
    myEntry<Destination.CrossProfileWidgetProviders>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PackageFunctionScreen(
            R.string.cross_profile_widget, vm.cpwProviders,
            vm::getCpwProviders, vm::setCpwProvider, ::navigateUp, container.chosenPackage,
            ::choosePackage, ::navigateToAppGroups, container.appGroupsState, null,
            vm.allPackagesState, vm::getAllPackages,
            vm.isDefaultSwitchView(), vm::saveSwitchViewSetting
        )
    }
    myEntry<Destination.CredentialManagerPolicy>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        CredentialManagerPolicyScreen(
            vm, container.chosenPackage, ::choosePackage, ::navigateUp
        )
    }
    myEntry<Destination.PermittedAccessibilityServices>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PermittedAsAndImPackagesScreen(
            R.string.permitted_accessibility_services,
            R.string.system_accessibility_always_allowed, container.chosenPackage, ::choosePackage,
            vm.pasAllowAll, vm.pasPackages, vm::getPasPolicy, vm::setPasAllowAll, vm::setPasPackage,
            vm::applyPasPolicy, ::navigateUp
        )
    }
    myEntry<Destination.PermittedInputMethods>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        PermittedAsAndImPackagesScreen(
            R.string.permitted_ime, R.string.system_ime_always_allowed,
            container.chosenPackage, ::choosePackage, vm.pimAllowAll, vm.pimPackages,
            vm::getPimPolicy, vm::setPimAllowAll,
            vm::setPimPackage, vm::applyPimPolicy, ::navigateUp
        )
    }
    myEntry<Destination.EnableSystemApp>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        EnableSystemAppScreen(
            container.chosenPackage, {
                navigate(
                    Destination.ApplicationsList(
                        AppChooserMode.SingleChoose, AppChooserFilter(
                            userApps = AppFilterState.No, installed = AppFilterState.No
                        )
                    )
                )
            }, vm::enableSystemApp, ::navigateUp
        )
    }
    myEntry<Destination.SetDefaultDialer>(
        metadata = navParentKey<Destination.ApplicationFeatures>()
    ) {
        val vm = viewModel<AppFeaturesViewModel>()
        SetDefaultDialerScreen(
            container.chosenPackage, ::chooseSinglePackage, vm::setDefaultDialer, ::navigateUp
        )
    }
    myEntry<Destination.ManagedConfiguration> {
        ManagedConfigurationScreen(
            viewModel(factory = viewModelFactory {
                ManagedConfigurationViewModel(
                    it.packageName, container.app, container.privilegeHelper, container.toastChannel
                )
            }), ::navigateUp, ::navigate
        )
    }
    myEntry<Destination.ManagedConfigurationValueEditor>(
        metadata = navParentKey<Destination.ManagedConfiguration>()
    ) {
        ManagedConfigurationValueEditorScreen(viewModel(), it.id, it.isInt, ::navigateUp)
    }
    myEntry<Destination.ManagedConfigurationBooleanEditor>(
        metadata = navParentKey<Destination.ManagedConfiguration>()
    ) {
        ManagedConfigurationBooleanEditorScreen(viewModel(), it.id, ::navigateUp)
    }
    myEntry<Destination.ManagedConfigurationListEditor>(
        metadata = navParentKey<Destination.ManagedConfiguration>()
    ) {
        ManagedConfigurationListEditorScreen(viewModel(), it.id, ::navigateUp)
    }
    myEntry<Destination.AppGroups> {
        AppGroupsScreen(
            viewModel(factory = container.viewModelFactory),
            { navigate(Destination.EditAppGroup) },
            ::navigateUp
        )
    }
    myEntry<Destination.EditAppGroup>(
        metadata = navParentKey<Destination.AppGroups>()
    ) {
        EditAppGroupScreen(
            viewModel(), ::navigateUp, ::choosePackage, container.chosenPackage
        )
    }

    myEntry<Destination.UserRestriction> {
        UserRestrictionScreen(
            viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate
        )
    }
    myEntry<Destination.UserRestrictionEditor>(
        metadata = navParentKey<Destination.UserRestriction>()
    ) {
        UserRestrictionEditorScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.UserRestrictionOptions>(
        metadata = navParentKey<Destination.UserRestriction>()
    ) {
        UserRestrictionOptionsScreen(it, viewModel(), ::navigateUp)
    }

    myEntry<Destination.Users> {
        UsersScreen(viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate)
    }
    myEntry<Destination.UserInfo>(
        metadata = navParentKey<Destination.Users>()
    ) {
        UserInfoScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.UsersOptions>(
        metadata = navParentKey<Destination.Users>()
    ) {
        UsersOptionsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.UserOperation>(
        metadata = navParentKey<Destination.Users>()
    ) {
        UserOperationScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.CreateUser>(
        metadata = navParentKey<Destination.Users>()
    ) {
        CreateUserScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.ChangeUsername>(
        metadata = navParentKey<Destination.Users>()
    ) {
        ChangeUsernameScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.UserSessionMessage>(
        metadata = navParentKey<Destination.Users>()
    ) {
        UserSessionMessageScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.AffiliationId>(
        metadata = navParentKey<Destination.Users>()
    ) {
        AffiliationIdScreen(viewModel(), ::navigateUp)
    }

    myEntry<Destination.Password> {
        PasswordScreen(viewModel(factory = container.viewModelFactory), ::navigateUp, ::navigate)
    }
    myEntry<Destination.PasswordInfo>(
        metadata = navParentKey<Destination.Password>()
    ) {
        PasswordInfoScreen(
            viewModel(), ::navigateUp
        )
    }
    myEntry<Destination.ResetPasswordToken>(
        metadata = navParentKey<Destination.Password>()
    ) {
        ResetPasswordTokenScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.ResetPassword>(
        metadata = navParentKey<Destination.Password>()
    ) {
        ResetPasswordScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.RequiredPasswordComplexity>(
        metadata = navParentKey<Destination.Password>()
    ) {
        RequiredPasswordComplexityScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.KeyguardDisabledFeatures>(
        metadata = navParentKey<Destination.Password>()
    ) {
        KeyguardDisabledFeaturesScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.RequiredPasswordQuality>(
        metadata = navParentKey<Destination.Password>()
    ) {
        RequiredPasswordQualityScreen(viewModel(), ::navigateUp)
    }

    myEntry<Destination.TimeBlocker> {
        TimeBlockerScreen(viewModel(factory = container.viewModelFactory), ::navigate, ::navigateUp)
    }
    myEntry<Destination.TimeBlockerEdit>(
        metadata = navParentKey<Destination.TimeBlocker>()
    ) { params ->
        TimeBlockerEditScreen(
            params.ruleId, viewModel(), container.chosenPackage, ::chooseSinglePackage, ::navigateUp
        )
    }

    myEntry<Destination.Settings> {
        SettingsScreen(viewModel(factory = container.viewModelFactory), ::navigate, ::navigateUp)
    }
    myEntry<Destination.Pairing> {
        PairingScreen(viewModel(factory = container.viewModelFactory), ::navigateUp)
    }
    myEntry<Destination.SettingsOptions>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        SettingsOptionsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.AppearanceSettings>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        AppearanceScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.ShortcutSettings>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        ShortcutSettingsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.AppLockSettings>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        AppLockSettingsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.SettingsSync>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        SettingsSyncScreen(viewModel(), ::navigate, ::navigateUp)
    }
    myEntry<Destination.ApiSettings>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        ApiSettings(viewModel(), ::navigateUp)
    }
    myEntry<Destination.ExportSettings>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        val vm = viewModel<SettingsViewModel>()
        val qrBitmap by vm.syncQrBitmap.collectAsState()
        val exportSummary by vm.syncExportSummary.collectAsState()
        ExportSettingsScreen(qrBitmap, exportSummary, ::navigateUp)
    }
    myEntry<Destination.ImportSettings>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        ImportSettingsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.NotificationSettings>(
        metadata = navParentKey<Destination.Settings>()
    ) {
        NotificationsScreen(viewModel(), ::navigateUp)
    }
    myEntry<Destination.About> { AboutScreen(::navigateUp) }
}
