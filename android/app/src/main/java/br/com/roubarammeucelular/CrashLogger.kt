package br.com.roubarammeucelular

import android.util.Log
import br.com.roubarammeucelular.core.ErrorReport
import java.time.Instant

/** Logs every uncaught error as one JSON line, then hands it to Android's own handler, which ends the process. */
object CrashLogger {
    private const val TAG = "RMC"

    fun install() {
        val android = checkNotNull(Thread.getDefaultUncaughtExceptionHandler()) { "Android set no uncaught exception handler" }
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            log(error, thread)
            android.uncaughtException(thread, error)
        }
    }

    /** Logs an error the app goes on after. */
    fun log(error: Throwable, thread: Thread = Thread.currentThread()) {
        Log.e(TAG, ErrorReport.toJson(Instant.now(), thread.name, error))
    }
}
