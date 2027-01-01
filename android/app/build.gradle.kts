import org.jetbrains.kotlin.gradle.dsl.JvmTarget
plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
val ver = file("../../VERSION").readText().trim()
val mobileBuild = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 0
val n = ver.split(".").map { it.toInt() }
android {
  namespace = "app.penumbra.tv"; compileSdk = 36
  defaultConfig {
    applicationId = "app.penumbra.tv"; minSdk = 26; targetSdk = 34; versionName = "$ver-mobile.$mobileBuild"; versionCode = 200000 + mobileBuild
    // TVs and boxes are ARM. The test machine on GitHub is x86_64.
    ndk { abiFilters += (findProperty("abis") as String? ?: "arm64-v8a,armeabi-v7a").split(",") }
  }
  signingConfigs { create("release") { val ks = System.getenv("PENUMBRA_KEYSTORE"); if (ks != null) { storeFile = file(ks); storePassword = System.getenv("PENUMBRA_KEYSTORE_PASSWORD"); keyAlias = "penumbra"; keyPassword = System.getenv("PENUMBRA_KEYSTORE_PASSWORD") } } }
  buildTypes { release { isMinifyEnabled = false; if (System.getenv("PENUMBRA_KEYSTORE") != null) signingConfig = signingConfigs.getByName("release") } }
  compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
  buildFeatures { buildConfig = true }
  packaging { jniLibs { useLegacyPackaging = true; pickFirsts += "**/libc++_shared.so" }; resources { excludes += "META-INF/*" } }
  lint { abortOnError = false; checkReleaseBuilds = false }
}
kotlin { compilerOptions { jvmTarget = JvmTarget.JVM_17 } }
dependencies {
  implementation("dev.jdtech.mpv:libmpv:1.1.0")
  implementation("org.libtorrent4j:libtorrent4j:2.1.0-39")
  implementation("org.libtorrent4j:libtorrent4j-android-arm64:2.1.0-39")
  implementation("org.libtorrent4j:libtorrent4j-android-arm:2.1.0-39")
  implementation("org.libtorrent4j:libtorrent4j-android-x86_64:2.1.0-39")
  implementation("io.github.dokar3:quickjs-kt-android:1.1.4")
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
  implementation("androidx.recyclerview:recyclerview:1.4.0")
  implementation("androidx.core:core-ktx:1.16.0")
  implementation("com.google.zxing:core:3.5.4")
}
// libmpv asks for a newer compile SDK than this Gradle plugin knows. It uses nothing from it.
tasks.matching { it.name.startsWith("check") && it.name.endsWith("AarMetadata") }.configureEach { enabled = false }
