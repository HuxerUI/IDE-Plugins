plugins {
    java
    id("org.jetbrains.intellij.platform") version "2.18.1"
}

group = "org.huxerui"
version = "0.4.0"

val clionPath = providers.gradleProperty("clionPath")
val androidStudioPath = providers.gradleProperty("androidStudioPath")
val verifyAndroidStudioVersion = providers.gradleProperty("verifyAndroidStudioVersion")
val javaToolchainVersion = providers.gradleProperty("javaToolchainVersion").map(String::toInt).orElse(21)

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

dependencies {
    implementation("com.github.weisj:jsvg:2.2.0")
    implementation("io.github.bonede:tree-sitter:0.26.6")
    implementation("io.github.bonede:tree-sitter-cpp:0.23.4")
    intellijPlatform {
        if (!clionPath.isPresent) {
            clion("2025.3")
        } else {
            local(clionPath.get())
        }
        bundledPlugin("com.intellij.cmake")
        bundledPlugin("com.intellij.nativeDebug")
        bundledPlugin("org.jetbrains.plugins.clion.radler")
        testFramework(org.jetbrains.intellij.platform.gradle.TestFrameworkType.Platform)
        pluginVerifier()
    }
    testImplementation(platform("org.junit:junit-bom:5.13.4"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testImplementation("junit:junit:4.13.2")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

java {
    toolchain {
        languageVersion = javaToolchainVersion.map(JavaLanguageVersion::of)
    }
}

intellijPlatform {
    pluginConfiguration {
        id = "org.huxerui"
        name = "HuxerUI"
        version = project.version.toString()
        description = """
            <p>Create, build, and run HuxerUI projects in CLion and Android Studio.</p>
            <ul>
                <li>Create App and Library projects with CMake or mcpp, and select a HuxerUI SDK for each project.</li>
                <li>Run and debug desktop apps in CLion, or open platform/android in Android Studio for native Gradle and NDK debugging. Select Web, Android, or iOS targets from the Run toolbar.</li>
                <li>Build and package apps, diagnose toolchains, and relaunch on source changes with Watch.</li>
                <li>Complete composable attributes and navigate from resource references to their source files.</li>
                <li>Preview CMake Views with sample arguments in a native tool window that refreshes after saves.</li>
            </ul>
            <p>Requires CLion 2024.3+ or Android Studio Meerkat (2024.3.1+). Project creation and CMake workflows require HuxerUI SDK 0.5.0 or later.</p>
            <p><a href="https://github.com/HuxerUI/HuxerUI">HuxerUI documentation and SDK releases</a></p>
        """.trimIndent()
        changeNotes = """
            <p>HuxerUI 0.4.0</p>
            <ul>
                <li>Discover local Apple Developer teams, code-signing certificates, and provisioning profiles via <code>huxerui signing ios --json</code>, separating Automatic (Team) and Manual (Provisioning Profile + Certificate) signing.</li>
                <li>Add <strong>iOS Code Signing...</strong> configuration dialog (in Tools &gt; HuxerUI, Run Target, and Build &gt; iOS), <strong>Open in Xcode</strong> support, and inline local Bundle ID overrides written to gitignored <code>platform/ios/Config/Local.xcconfig</code> with <code>com.example.*</code> collision warnings and pre-flight prompts before physical-device runs or <code>.ipa</code> packaging.</li>
                <li>Support iOS and Linux package formats (<code>development</code>, <code>ad-hoc</code>, <code>app-store</code>, <code>enterprise</code>, <code>xcarchive</code>, <code>simulator</code>, <code>appimage</code>, <code>deb</code>, <code>rpm</code>) and custom <code>ExportOptions.plist</code> in Build/Package with Options.</li>
                <li>Add separate <strong>Package Release (IPA)</strong> and <strong>Package Simulator (.app)</strong> actions for iOS, label iOS targets as <code>(Device)</code> / <code>(Simulator)</code>, collapse offline/unavailable mobile devices into a submenu, and remember the user's reverse-domain Project ID prefix in New Project wizards.</li>
            </ul>
        """.trimIndent()
        ideaVersion {
            sinceBuild = "243"
            untilBuild = provider { null }
        }
        vendor {
            name = "HuxerUI"
            url = "https://github.com/HuxerUI"
        }
    }
    pluginVerification {
        ides {
            if (clionPath.isPresent) {
                local(clionPath)
                if (androidStudioPath.isPresent) {
                    local(androidStudioPath)
                }
                if (verifyAndroidStudioVersion.isPresent) {
                    create(
                        org.jetbrains.intellij.platform.gradle.IntelliJPlatformType.AndroidStudio,
                        verifyAndroidStudioVersion.get()
                    )
                }
            } else {
                recommended()
                create(org.jetbrains.intellij.platform.gradle.IntelliJPlatformType.AndroidStudio, "2024.3.1.13")
            }
        }
    }
}

tasks {
    buildPlugin {
        from(layout.projectDirectory.file("LICENSE"))
        from(layout.projectDirectory.file("THIRD_PARTY_NOTICES"))
    }
    withType<JavaCompile>().configureEach {
        options.encoding = "UTF-8"
        options.release = 21
    }
    test {
        useJUnitPlatform()
        val testTemporaryDirectory = layout.buildDirectory.dir("tmp/test-jvm")
        doFirst {
            testTemporaryDirectory.get().asFile.mkdirs()
        }
        systemProperty("java.io.tmpdir", testTemporaryDirectory.get().asFile.absolutePath)
    }
}
