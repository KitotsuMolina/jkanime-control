plugins { id("com.android.application") }

val releaseKeyPath = providers.environmentVariable("JK_RELEASE_KEYSTORE").orNull
val buildNumber = providers.environmentVariable("JK_BUILD_NUMBER").orNull?.toIntOrNull()

android {
    namespace = "dev.kitotsu.jkanimecontrol"
    compileSdk = 37
    defaultConfig {
        applicationId = "dev.kitotsu.jkanimecontrol"
        minSdk = 26
        targetSdk = 33
        versionCode = buildNumber?.let { 10000 + it } ?: 10
        versionName = buildNumber?.let { "0.3.5.$it" } ?: "0.3.5"
    }
    if (releaseKeyPath != null) {
        signingConfigs {
            create("release") {
                storeFile = file(releaseKeyPath)
                storePassword = providers.environmentVariable("JK_RELEASE_STORE_PASSWORD").get()
                keyAlias = providers.environmentVariable("JK_RELEASE_KEY_ALIAS").get()
                keyPassword = providers.environmentVariable("JK_RELEASE_KEY_PASSWORD").get()
            }
        }
        buildTypes.getByName("release").signingConfig = signingConfigs.getByName("release")
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    implementation("androidx.core:core:1.19.1")
}
