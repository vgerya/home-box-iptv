package app.homebox.iptv

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** The page in the package must be complete: Gradle puts the two functions shared with service.js into phone.html. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PhonePageTest {
    @Test fun sharedFunctionsAreInside() {
        val page = RuntimeEnvironment.getApplication().assets.open("phone.html").use { it.readBytes().decodeToString() }
        assertFalse("/*SHARED*/ is still empty: see webAssets in build.gradle.kts", page.contains("/*SHARED*/"))
        assertTrue(page.contains("function extractUrl(") && page.contains("function parseXtream("))
    }
}
