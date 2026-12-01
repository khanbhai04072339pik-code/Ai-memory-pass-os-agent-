# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Preserve WebView JavascriptInterface annotations and native OS bridge methods
-keepattributes *Annotation*,JavascriptInterface
-keepclassmembers class com.aimemorypass.agent.AndroidOSBridge {
   @android.webkit.JavascriptInterface <methods>;
   public *;
}
-keep class com.aimemorypass.agent.** { *; }

# Preserve line numbers and source file names for stack traces
-keepattributes SourceFile,LineNumberTable

