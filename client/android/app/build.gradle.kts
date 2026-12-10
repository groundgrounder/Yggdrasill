plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "dev.groundgrounder.yggdrasill_client"
    compileSdk = flutter.compileSdkVersion
    val envNdkPath = listOf("ANDROID_NDK_HOME", "ANDROID_NDK_ROOT", "NDK_HOME")
        .firstNotNullOfOrNull { System.getenv(it)?.trim()?.takeIf { v -> v.isNotEmpty() } }
    if (envNdkPath != null) {
        ndkPath = envNdkPath
        val sourceProps = file("$envNdkPath/source.properties")
        val detectedVersion = if (sourceProps.exists()) {
            sourceProps.readLines()
                .firstOrNull { it.trim().startsWith("Pkg.Revision") }
                ?.substringAfter("=")
                ?.trim()
        } else {
            null
        }
        ndkVersion = detectedVersion ?: flutter.ndkVersion
    } else {
        ndkVersion = flutter.ndkVersion
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "dev.groundgrounder.yggdrasill_client"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    val signingEnv = listOf(
        "ANDROID_KEYSTORE_PATH",
        "ANDROID_KEYSTORE_PASSWORD",
        "ANDROID_KEY_ALIAS",
        "ANDROID_KEY_PASSWORD",
    ).associateWith { System.getenv(it)?.takeUnless { value -> value.isBlank() } }
    val missingSigningEnv = signingEnv.filterValues { it == null }.keys
    val requireReleaseSigning = System.getenv("ANDROID_REQUIRE_RELEASE_SIGNING").equals("true", ignoreCase = true)
    if (requireReleaseSigning && missingSigningEnv.isNotEmpty()) {
        throw GradleException("Android release signing requires: ${missingSigningEnv.joinToString()}")
    }

    if (missingSigningEnv.isEmpty()) {
        signingConfigs.create("release") {
            storeFile = file(checkNotNull(signingEnv.getValue("ANDROID_KEYSTORE_PATH")))
            storePassword = signingEnv.getValue("ANDROID_KEYSTORE_PASSWORD")
            keyAlias = signingEnv.getValue("ANDROID_KEY_ALIAS")
            keyPassword = signingEnv.getValue("ANDROID_KEY_PASSWORD")
        }
    }

    buildTypes {
        release {
            signingConfig = when {
                missingSigningEnv.isEmpty() -> signingConfigs.getByName("release")
                // Build-only CI verifies the APK contents without signing credentials.
                System.getenv("CI").equals("true", ignoreCase = true) -> null
                else -> signingConfigs.getByName("debug")
            }
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
