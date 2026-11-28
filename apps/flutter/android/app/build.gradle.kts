import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "app.hearth.dashboard"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        applicationId = "app.hearth.dashboard"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = 28
        targetSdk = 36
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    buildTypes {
        release {
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

flutter {
    source = "../.."
}

// HTTPS everywhere, except the dashboard's home-network address (used only when Tailscale is off). The address is
// `hearth.lanHost` from `-Phearth.lanHost=…` or android/local.properties (not committed); the example below without
// either. The emulator reaches the Mac at 10.0.2.2.
val lanHost: String = (findProperty("hearth.lanHost") as String?) ?: Properties().apply {
    rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}.getProperty("hearth.lanHost", "192.168.1.10")
val networkConfigDir = layout.buildDirectory.dir("generated/hearth-res")
android.sourceSets["main"].res.srcDir(networkConfigDir)
networkConfigDir.get().file("xml/network_security_config.xml").asFile.apply {
    parentFile.mkdirs()
    writeText(
        """
        <?xml version="1.0" encoding="utf-8"?>
        <network-security-config>
            <base-config cleartextTrafficPermitted="false" />
            <domain-config cleartextTrafficPermitted="true">
                <domain includeSubdomains="false">$lanHost</domain>
            </domain-config>
        </network-security-config>
        """.trimIndent() + "\n",
    )
}
