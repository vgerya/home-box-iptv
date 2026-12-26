import java.util.Properties

plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

/* The release key lives outside the repository. HOMEBOX_KEYSTORE names another properties file with
   storeFile, storePassword, keyAlias, keyPassword. Without it the release is signed with the debug key. */
val keys = Properties().apply {
    val f = file(System.getenv("HOMEBOX_KEYSTORE") ?: "/home/claude/keys/keystore.properties")
    if (f.isFile) f.inputStream().use { load(it) }
}

android {
    namespace = "app.homebox.iptv"
    compileSdk = 35
    defaultConfig {
        applicationId = "app.homebox.iptv"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        androidResources.localeFilters += listOf("en", "ru")
    }
    signingConfigs {
        if (keys.getProperty("storeFile") != null) create("release") {
            storeFile = file(keys.getProperty("storeFile"))
            storePassword = keys.getProperty("storePassword")
            keyAlias = keys.getProperty("keyAlias")
            keyPassword = keys.getProperty("keyPassword")
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    buildFeatures { buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
    testOptions { unitTests.isIncludeAndroidResources = true; unitTests.isReturnDefaultValues = true }
    packaging { resources.excludes += setOf("META-INF/*.version", "META-INF/**/LICENSE.txt", "kotlin/**", "DebugProbesKt.bin") }
    dependenciesInfo { includeInApk = false; includeInBundle = false }
    lint { checkReleaseBuilds = false; checkTestSources = false; textReport = true }
}

/* The page: ../app (the TV app, without what only Tizen needs) with android/web laid over it. One source of truth. */
abstract class WebAssets : DefaultTask() {
    @get:InputDirectory @get:PathSensitive(PathSensitivity.RELATIVE) abstract val app: DirectoryProperty
    @get:InputDirectory @get:PathSensitive(PathSensitivity.RELATIVE) abstract val web: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty
    @get:Inject abstract val fs: FileSystemOperations

    @TaskAction fun run() {
        fs.sync {
            into(out)
            duplicatesStrategy = DuplicatesStrategy.INCLUDE
            from(app) { include("index.html", "css/**", "js/**", "fonts/**") }
            from(app.dir("service")) { include("phone.html"); }
            from(web) { exclude("dev/**") }
        }
        /* the same change as tvPage() in web/dev/serve.js */
        val page = out.file("index.html").get().asFile
        val before = page.readText()
        val link = "<script src=\"js/core/link.js\"></script>"
        val after = before.replace(Regex("<script src=\"\\\$WEBAPIS[^>]*></script>\\s*"), "")
            .replace(link, "$link\n<script src=\"native.js\"></script>")
        check("native.js" in after && "WEBAPIS" !in after) { "app/index.html has changed: native.js was not inserted" }
        page.writeText(after)
        /* the phone page checks addresses with the very functions of the TV service */
        val js = app.file("service/service.js").get().asFile.readText()
        val from = js.indexOf("function extractUrl("); val to = js.indexOf("function xtreamBase(")
        val phone = out.file("phone.html").get().asFile
        check(from in 0 until to && "/*SHARED*/" in phone.readText()) { "phone.html or service.js has changed" }
        phone.writeText(phone.readText().replace("/*SHARED*/", js.substring(from, to)))
    }
}
val webAssets = tasks.register<WebAssets>("webAssets") {
    app.set(rootProject.layout.projectDirectory.dir("../app"))
    web.set(rootProject.layout.projectDirectory.dir("web"))
}
androidComponents.onVariants { it.sources.assets?.addGeneratedSourceDirectory(webAssets, WebAssets::out) }

dependencies {
    val media3 = "1.8.0"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-exoplayer-dash:$media3")
    implementation("androidx.media3:media3-exoplayer-rtsp:$media3")
    implementation("androidx.core:core:1.8.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    /* native graphics are not needed (see robolectric.properties), and the archive is 100 MB */
    testImplementation("org.robolectric:robolectric:4.14.1") { exclude(module = "nativeruntime-dist-compat") }
}
