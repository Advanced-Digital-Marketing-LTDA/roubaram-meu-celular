package br.com.roubarammeucelular.feature.settings

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import br.com.roubarammeucelular.CrashLogger
import br.com.roubarammeucelular.R
import br.com.roubarammeucelular.ui.ConfirmTextButton
import java.util.concurrent.Executors

/**
 * Asks for the camera and scans until [decode] gives a result. A QR code it gives null for shows the [invalid] text, once.
 * [onResult] is called once, off the main thread.
 */
@Composable
fun <T : Any> QrScanner(
    @StringRes hint: Int, @StringRes invalid: Int, decode: (ByteArray) -> T?, onResult: (T) -> Unit
) {
    val context = LocalContext.current
    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                    android.content.pm.PackageManager.PERMISSION_GRANTED
        )
    }
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted -> hasCameraPermission = granted }
    var invalidQrShown by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (!hasCameraPermission) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    if (hasCameraPermission) {
        CameraScanner(
            decode = decode,
            onResult = onResult,
            onInvalid = { invalidQrShown = true }
        )
        Spacer(Modifier.height(12.dp))
        Text(
            stringResource(hint),
            style = MaterialTheme.typography.bodyMedium
        )
    } else {
        Spacer(Modifier.height(24.dp))
        Text(
            stringResource(R.string.sync_camera_permission_needed),
            style = MaterialTheme.typography.bodyMedium
        )
        Spacer(Modifier.height(12.dp))
        Button({ permissionLauncher.launch(Manifest.permission.CAMERA) }) {
            Text(stringResource(R.string.sync_grant_camera))
        }
    }

    if (invalidQrShown) {
        AlertDialog(
            onDismissRequest = { invalidQrShown = false },
            title = { Text(stringResource(R.string.error)) },
            text = { Text(stringResource(invalid)) },
            confirmButton = {
                ConfirmTextButton { invalidQrShown = false }
            }
        )
    }
}

@Composable
private fun <T : Any> CameraScanner(
    decode: (ByteArray) -> T?,
    onResult: (T) -> Unit,
    onInvalid: () -> Unit
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    val executor = remember { Executors.newSingleThreadExecutor() }
    val cameraProviderState = remember { mutableStateOf<ProcessCameraProvider?>(null) }
    var scanning by remember { mutableStateOf(true) }
    // Notify about a foreign/invalid QR at most once per scanning session
    var invalidNotified by remember { mutableStateOf(false) }
    // Set when the composable is disposed before the camera finished binding
    val disposed = remember { java.util.concurrent.atomic.AtomicBoolean(false) }

    DisposableEffect(Unit) {
        onDispose {
            disposed.set(true)
            cameraProviderState.value?.unbindAll()
            executor.shutdown()
        }
    }

    AndroidView(
        factory = { ctx ->
            val previewView = PreviewView(ctx)
            val cameraProviderFuture = ProcessCameraProvider.getInstance(ctx)
            cameraProviderFuture.addListener({
                val cameraProvider = cameraProviderFuture.get()
                if (disposed.get()) {
                    // Composable left while camera was starting; don't leak the binding
                    return@addListener
                }
                cameraProviderState.value = cameraProvider
                val preview = Preview.Builder().build().also {
                    it.surfaceProvider = previewView.surfaceProvider
                }
                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                analysis.setAnalyzer(executor) { imageProxy ->
                    imageProxy.use {
                        if (scanning) {
                            val bytes = QrUtils.decodeImageProxy(it)
                            if (bytes != null) {
                                val result = decode(bytes)
                                if (result != null) {
                                    scanning = false
                                    onResult(result)
                                } else if (!invalidNotified) {
                                    invalidNotified = true
                                    onInvalid()
                                }
                            }
                        }
                    }
                }
                try {
                    cameraProvider.unbindAll()
                    cameraProvider.bindToLifecycle(
                        lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis
                    )
                } catch (e: Exception) {
                    // Camera unavailable (emulator, in use) — nothing sensible to show
                    CrashLogger.log(e)
                }
            }, ContextCompat.getMainExecutor(ctx))
            previewView
        },
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(1f)
            .padding(8.dp)
    )
}
