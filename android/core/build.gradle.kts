import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.tasks.KotlinCompile

plugins {
    id("org.jetbrains.kotlin.jvm")
    alias(libs.plugins.pitest)
}

java {
    sourceCompatibility = JavaVersion.VERSION_11
    targetCompatibility = JavaVersion.VERSION_11
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_11
        // Leaves out the null checks Kotlin adds around Java calls, which no test can reach.
        freeCompilerArgs.add("-Xno-call-assertions")
    }
}

dependencies {
    implementation(libs.serialization)
    testImplementation(platform(libs.junit.bom))
    testImplementation(libs.junit.jupiter)
    testImplementation(libs.jqwik)
    testRuntimeOnly(libs.junit.platform.launcher)
}

// The library targets Java 11 like the app; JUnit 6 needs Java 17, so only the tests use it.
listOf("testCompileClasspath", "testRuntimeClasspath").forEach {
    configurations.named(it) { attributes.attribute(TargetJvmVersion.TARGET_JVM_VERSION_ATTRIBUTE, 17) }
}
tasks.named<JavaCompile>("compileTestJava") {
    sourceCompatibility = "17"
    targetCompatibility = "17"
}
tasks.named<KotlinCompile>("compileTestKotlin") {
    compilerOptions.jvmTarget = JvmTarget.JVM_17
}

tasks.test {
    useJUnitPlatform()
}

pitest {
    pitestVersion = libs.versions.pitest.get()
    junit5PluginVersion = libs.versions.pitestJunit5.get()
    targetClasses = listOf("br.com.roubarammeucelular.core.*")
    mutationThreshold = 100
    timestampedReports = false
    outputFormats = listOf("HTML", "XML")
}
