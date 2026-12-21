package br.com.roubarammeucelular.feature.user_restriction

import android.content.Context
import android.os.UserManager
import androidx.lifecycle.ViewModel
import br.com.roubarammeucelular.MyApplication
import br.com.roubarammeucelular.PrivilegeHelper
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.feature.settings.SettingsRepository
import br.com.roubarammeucelular.utils.PrivilegeStatus
import br.com.roubarammeucelular.utils.ShortcutUtils
import br.com.roubarammeucelular.utils.ToastChannel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

class UserRestrictionViewModel(
    val application: MyApplication, val ph: PrivilegeHelper, val settingsRepo: SettingsRepository,
    val privilegeState: StateFlow<PrivilegeStatus>, val toastChannel: ToastChannel
) : ViewModel() {
    val restrictionsState = MutableStateFlow(emptyMap<String, Boolean>())

    fun getRestrictions() {
        val um = application.getSystemService(Context.USER_SERVICE) as UserManager
        val bundle = um.userRestrictions
        restrictionsState.value = bundle.keySet().associateWith { bundle.getBoolean(it) }
    }

    fun setRestriction(name: String, state: Boolean) = ph.safeDpmCall {
        val result = try {
            if (state) {
                dpm.addUserRestriction(dar, name)
            } else {
                dpm.clearUserRestriction(dar, name)
            }
            restrictionsState.update { it.plus(name to state) }
            getRestrictions()
            ShortcutUtils.updateUserRestrictionShortcuts(
                application, settingsRepo, name, state
            )
            true
        } catch (_: SecurityException) {
            false
        }
        if (!result) toastChannel.sendStatus(false)
    }

    fun createShortcut(id: String) {
        val result = ShortcutUtils.pinUserRestrictionShortcut(
            application, settingsRepo, id, restrictionsState.value[id] ?: true
        )
        if (!result) toastChannel.sendText(R.string.unsupported)
    }
}
