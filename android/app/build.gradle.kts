import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.compose)
    alias(libs.plugins.serialization)
}

// Release builds are signed with the private key. Debug builds use the debug key Android's tools make.
val keystoreFile = providers.environmentVariable("RMC_KEYSTORE_FILE").filter { it.isNotBlank() }
val keystorePassword = providers.environmentVariable("RMC_KEYSTORE_PASSWORD").filter { it.isNotBlank() }

// Gradle's configuration cache would keep the password on the disk.
if (keystorePassword.isPresent && gradle.startParameter.isConfigurationCacheRequested) {
    throw GradleException("Add --no-configuration-cache: with RMC_KEYSTORE_PASSWORD set, the cache would keep the password.")
}

val checkReleaseKey by tasks.registering {
    group = "verification"
    description = "Stops when the private signing key for release builds is missing."
    val file = keystoreFile
    val password = keystorePassword
    doLast {
        val missing = mapOf("RMC_KEYSTORE_FILE" to file, "RMC_KEYSTORE_PASSWORD" to password).filterValues { !it.isPresent }.keys
        if (missing.isNotEmpty()) throw GradleException("Not set: ${missing.joinToString()}. A release build needs the private signing key: see android/README.md.")
        if (!File(file.get()).isAbsolute) throw GradleException("RMC_KEYSTORE_FILE is not a full path: ${file.get()}")
        if (!File(file.get()).isFile) throw GradleException("RMC_KEYSTORE_FILE is not a file: ${file.get()}")
    }
}

tasks.matching { it.name == "preReleaseBuild" }.configureEach { dependsOn(checkReleaseKey) }

// Without the key, "assemble" builds the debug apps alone and says so, and asking for a release says what is missing.
if (!keystoreFile.isPresent && !keystorePassword.isPresent) {
    androidComponents.beforeVariants(androidComponents.selector().withBuildType("release")) { it.enable = false }
    tasks.named("assemble") {
        doLast { logger.warn("No release app was built. Not set: RMC_KEYSTORE_FILE, RMC_KEYSTORE_PASSWORD.") }
    }
    listOf("assembleRelease", "bundleRelease").forEach {
        tasks.register(it) {
            group = "build"
            description = "Needs the private signing key: see android/README.md."
            dependsOn(checkReleaseKey)
        }
    }
}

android {
    signingConfigs {
        create("release") {
            storeFile = keystoreFile.orNull?.let(::File)
            storePassword = keystorePassword.orNull
            keyPassword = keystorePassword.orNull
            keyAlias = "rmc"
        }
    }
    namespace = "br.com.roubarammeucelular"
    compileSdk = 37
    buildToolsVersion = "37.0.0"

    lint.checkReleaseBuilds = false
    lint.disable += "All"

    defaultConfig {
        applicationId = "br.com.roubarammeucelular"
        minSdk = 23
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("release")
        }
        create("fastDebug") {
            initWith(getByName("debug"))
            isDebuggable = false
        }
    }
    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        // Some library require version 11, so we have to set it to 11 or newer
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    buildFeatures {
        compose = true
        aidl = true
    }
    androidResources {
        generateLocaleConfig = true
    }
    dependenciesInfo {
        includeInApk = false
    }
}

composeCompiler {
    includeSourceInformation = false
    includeTraceMarkers = false
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_11
    }
    sourceSets {
        all {
            languageSettings.optIn("kotlinx.serialization.ExperimentalSerializationApi")
        }
    }
}

gradle.taskGraph.whenReady {
    project.tasks.findByPath(":app:lint")?.enabled = false
    project.tasks.findByPath(":app:lintAnalyzeDebug")?.enabled = false
}

dependencies {
    coreLibraryDesugaring(libs.android.desugar)
    implementation(project(":core"))
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.lifecycle.viewmodel)
    implementation(libs.androidx.nav3.runtime)
    implementation(libs.androidx.nav3.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    debugImplementation(libs.androidx.compose.ui.tooling)
    implementation(libs.accompanist.drawablepainter)
    implementation(libs.accompanist.permissions)
    implementation(libs.androidx.material3)
    implementation(libs.material.icons.core)
    implementation(libs.shizuku.provider)
    implementation(libs.shizuku.api)
    implementation(libs.dhizuku.api)
    implementation(libs.dhizuku.server.api)
    implementation(libs.androidx.fragment)
    implementation(libs.hiddenApiBypass)
    implementation(libs.libsu.core)
    implementation(libs.libsu.service)
    implementation(libs.reoderable)
    implementation(libs.serialization)
    implementation(libs.zxing.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(kotlin("reflect"))
}