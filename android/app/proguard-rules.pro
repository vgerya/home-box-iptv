# The page calls these by name.
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-keepattributes *Annotation*
# Readable crash reports without class names of the app being public knowledge anywhere else.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
