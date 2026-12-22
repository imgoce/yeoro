package com.yeoro.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.kakao.sdk.auth.model.Prompt
import com.kakao.sdk.common.model.ClientError
import com.kakao.sdk.common.model.ClientErrorCause
import com.kakao.sdk.user.UserApiClient
import org.json.JSONObject

/**
 * 여로 WebView 호스트 액티비티.
 *
 * 카카오 로그인은 절대 WebView 안에서 직접 열지 않는다 — 카카오/구글 등은 보안상
 * 임베디드 WebView의 User-Agent를 감지해 로그인을 차단한다("disallowed_useragent").
 * 대신 카카오 SDK(UserApiClient)를 통해 카카오톡 앱 또는 시스템 브라우저(Custom Tabs)로
 * 로그인을 진행하고, 결과만 JS로 돌려준다.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var navigationBarArea: View

    // 위치 권한을 요청하는 동안 잠시 보관해두는 WebView geolocation 콜백.
    // 사용자가 권한 팝업에서 응답하면 onRequestPermissionsResult에서 이 콜백을 다시 살려준다.
    private var pendingGeolocationOrigin: String? = null
    private var pendingGeolocationCallback: GeolocationPermissions.Callback? = null

    // 로그아웃 직후 표시. 다음 카카오 로그인에서 계정 확인을 다시 받게 한다.
    private var forceKakaoReauth = false

    // 만에 하나 웹 콘텐츠 안의 링크가 카카오/OAuth 로그인 페이지로 직접 이동하려 하면
    // WebView 로딩을 막고 Chrome Custom Tabs로 열어주는 안전망.
    private val externalAuthHosts = setOf(
        "kauth.kakao.com",
        "accounts.kakao.com",
        "accounts.google.com",
    )

    // 카카오맵 길찾기(map.kakao.com)는 WebView 안이 아니라 Custom Tabs로 연다 —
    // 뒤로가기 한 번으로 여로 화면에 그대로 복귀할 수 있다.
    private val externalMapHosts = setOf(
        "map.kakao.com",
        "m.map.kakao.com",
        "place.map.kakao.com",   // 장소 상세 정보 페이지
    )

    private companion object {
        const val REQ_LOCATION = 100
        const val APP_PAGE_PREFIX = "file:///android_asset/www/"
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        setUpSystemBars()
        setUpBackButton()

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = true
        webView.settings.setGeolocationEnabled(true)

        webView.addJavascriptInterface(KakaoLoginBridge(this), "YeoroNative")

        webView.webViewClient = object : WebViewClient() {
            // minSdk 24부터는 String 오버로드가 아니라 이 WebResourceRequest 버전이 호출된다.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                // kakaomap:// intent:// 같은 앱 스킴 — 카카오맵 앱으로 넘긴다.
                // 앱이 없으면 조용히 무시 (WebView가 ERR_UNKNOWN_URL_SCHEME으로 깨지는 것 방지)
                val scheme = url.scheme ?: return false
                if (scheme != "http" && scheme != "https") {
                    try {
                        startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, url))
                    } catch (e: Exception) {
                        Log.w("Yeoro", "외부 앱 스킴 열기 실패: $url", e)
                    }
                    return true
                }
                val host = url.host ?: return false
                if (host in externalAuthHosts || host in externalMapHosts) {
                    openInCustomTabs(url.toString())
                    return true
                }
                return false
            }
        }

        // geolocation.js(navigator.geolocation)가 위치를 요청하면 이 콜백이 뜬다.
        // OS 권한이 이미 있으면 바로 허용하고, 없으면 콜백을 보관해둔 채 런타임 권한을
        // 요청한 뒤 onRequestPermissionsResult에서 그 콜백을 다시 살려 허용/거부한다.
        // (권한을 실제로 필요할 때만 물어보므로 첫 실행에서도 위치가 정상 동작한다.)
        webView.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?,
            ) {
                if (origin == null || callback == null) return
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false)
                    return
                }
                pendingGeolocationOrigin = origin
                pendingGeolocationCallback = callback
                ActivityCompat.requestPermissions(
                    this@MainActivity,
                    arrayOf(
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION,
                    ),
                    REQ_LOCATION,
                )
            }

            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                if (BuildConfig.DEBUG) {
                    Log.d("YeoroWebConsole", "${message.message()} (${message.sourceId()}:${message.lineNumber()})")
                }
                return true
            }
        }

        webView.loadUrl(APP_PAGE_PREFIX + "index.html")
    }

    /**
     * 상태바·내비게이션바·키보드 자리만큼 화면을 비워 둔다.
     *
     * 안드로이드 15부터(API 35 이상 대상 앱) 앱 화면이 상태바와 내비게이션바 뒤까지 채워진다.
     * 그대로 두면 여로의 제목 줄과 하단 메뉴가 가려진다. 버전마다 모양이 달라지지 않도록
     * 낮은 버전에서도 같은 방식으로 그린 뒤, 위아래 칸의 높이를 실제 크기에 맞춘다.
     */
    private fun setUpSystemBars() {
        navigationBarArea = findViewById(R.id.navigationBarArea)
        val statusBarArea = findViewById<View>(R.id.statusBarArea)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // 시스템이 내비게이션바에 덧칠하는 반투명 막을 끄고 여로 색이 그대로 보이게 한다
            window.isNavigationBarContrastEnforced = false
        }
        setDarkTheme(false)

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root)) { root, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            val keyboardUp = keyboard > bars.bottom
            // 키보드가 올라오면 그 위까지만 화면을 쓴다 — 입력칸이 가려지지 않는다
            root.setPadding(bars.left, 0, bars.right, if (keyboardUp) keyboard else 0)
            setHeight(statusBarArea, bars.top)
            setHeight(navigationBarArea, if (keyboardUp) 0 else bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    private fun setHeight(view: View, pixels: Int) {
        if (view.layoutParams.height == pixels) return
        view.layoutParams = view.layoutParams.apply { height = pixels }
    }

    /** KakaoLoginBridge(JS) → 여로의 밝은/어두운 모드에 맞춰 내비게이션바 색을 바꾼다. */
    fun setDarkTheme(dark: Boolean) {
        // 안드로이드 7은 내비게이션바 단추를 어둡게 바꿀 수 없어, 밝은 배경에서는 단추가 안 보인다
        val canDarkenIcons = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        val color = when {
            dark -> ContextCompat.getColor(this, R.color.navigation_bar_dark)
            canDarkenIcons -> ContextCompat.getColor(this, R.color.navigation_bar_light)
            else -> Color.BLACK
        }
        navigationBarArea.setBackgroundColor(color)
        @Suppress("DEPRECATION")   // 안드로이드 14 이하에서 쓰인다 (15부터는 위의 칸이 색을 칠한다)
        window.navigationBarColor = color
        WindowCompat.getInsetsController(window, window.decorView)
            .isAppearanceLightNavigationBars = !dark && canDarkenIcons
    }

    /**
     * 뒤로가기 — 열린 창 닫기 → 홈으로 → 앱 나가기.
     *
     * 여로는 한 페이지 안에서 화면만 바꾸는 구조라 WebView의 방문 기록으로는 뒤로 갈 수 없다.
     * 그래서 무엇을 닫을지는 웹(screens.js의 onNativeBack)이 정하고, 닫을 것이 없다고
     * 답할 때만 앱을 나간다. API 36부터는 onBackPressed()가 불리지 않아 이 방식을 쓴다.
     */
    private fun setUpBackButton() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // 여로 화면이 아닌 다른 페이지로 넘어가 있으면 먼저 돌아온다
                if (webView.url?.startsWith(APP_PAGE_PREFIX) != true && webView.canGoBack()) {
                    webView.goBack()
                    return
                }
                val script = "(typeof onNativeBack === 'function') ? onNativeBack() : false"
                webView.evaluateJavascript(script) { handled ->
                    if (handled == "true" || isFinishing || isDestroyed) return@evaluateJavascript
                    // 우리 처리를 잠깐 끄고 시스템 기본 동작(앱 나가기)에 맡긴다
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                }
            }
        })
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQ_LOCATION) return

        val granted = grantResults.any { it == PackageManager.PERMISSION_GRANTED }
        val origin = pendingGeolocationOrigin
        val callback = pendingGeolocationCallback
        pendingGeolocationOrigin = null
        pendingGeolocationCallback = null
        if (origin != null && callback != null) {
            callback.invoke(origin, granted, false)
        }
    }

    private fun hasLocationPermission(): Boolean =
        ContextCompat.checkSelfPermission(
            this, Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(
                this, Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED

    private fun openInCustomTabs(url: String) {
        try {
            CustomTabsIntent.Builder().build().launchUrl(this, Uri.parse(url))
        } catch (e: ActivityNotFoundException) {
            // 브라우저가 하나도 없거나 꺼 둔 기기 — 앱이 꺼지지 않도록 안내만 한다
            Log.w("Yeoro", "링크를 열 브라우저가 없음: $url", e)
            Toast.makeText(this, "링크를 열 수 있는 브라우저 앱이 없어요", Toast.LENGTH_SHORT).show()
        }
    }

    /** KakaoLoginBridge(JS) → 외부 페이지(카카오맵 등)를 브라우저 탭으로 연다. */
    fun openExternalUrl(url: String) {
        val uri = Uri.parse(url)
        // kakaomap:// 같은 앱 스킴은 Custom Tabs가 열지 못하므로 앱으로 바로 넘긴다.
        if (uri.scheme != "http" && uri.scheme != "https") {
            try {
                startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, uri))
            } catch (e: Exception) {
                Log.w("Yeoro", "외부 앱 스킴 열기 실패: $url", e)
            }
            return
        }
        openInCustomTabs(url)
    }

    /** KakaoLoginBridge(JS) → 여기로 진입. UI 스레드에서 호출된다. */
    fun startKakaoLogin() {
        // 아직 카카오 앱 키가 없으면(SDK 미초기화) 크래시 대신 안내 메시지를 웹으로 돌려준다.
        if (BuildConfig.KAKAO_NATIVE_APP_KEY.isBlank()) {
            notifyJs(success = false, message = "카카오 로그인이 아직 설정되지 않았습니다")
            return
        }
        // 로그아웃한 뒤라면 카카오톡으로 자동 로그인되지 않게, 계정 확인부터 다시 받는다.
        if (forceKakaoReauth) {
            forceKakaoReauth = false
            loginWithKakaoAccount(reauth = true)
            return
        }
        if (UserApiClient.instance.isKakaoTalkLoginAvailable(this)) {
            UserApiClient.instance.loginWithKakaoTalk(this) { token, error ->
                if (error != null) {
                    // 사용자가 카카오톡에서 로그인 창을 취소한 경우는 계정 로그인으로 폴백하지 않는다.
                    if (error is ClientError && error.reason == ClientErrorCause.Cancelled) {
                        notifyJs(success = false, message = "카카오 로그인 취소됨")
                    } else {
                        loginWithKakaoAccount()
                    }
                } else if (token != null) {
                    notifyAccessToken(token.accessToken)
                }
            }
        } else {
            loginWithKakaoAccount()
        }
    }

    /**
     * 카카오 세션 끊기 (로그아웃).
     *
     * 토큰만 지워서는 부족하다. 기기에 카카오톡이 로그인되어 있으면
     * 다음에 카카오 버튼을 누르는 순간 카카오톡이 곧바로 로그인시켜 주기 때문에,
     * 사용자 입장에서는 "로그아웃이 안 된 것"처럼 보인다.
     * 그래서 다음 로그인은 계정 확인을 다시 받도록 표시해 둔다.
     */
    fun logoutKakao() {
        if (BuildConfig.KAKAO_NATIVE_APP_KEY.isBlank()) return
        forceKakaoReauth = true
        UserApiClient.instance.logout { error ->
            if (error != null) Log.w("Yeoro", "카카오 로그아웃 실패", error)
        }
    }

    // 카카오톡 미설치 시(또는 로그아웃 직후 재인증이 필요할 때): SDK가 시스템 브라우저를 열어
    // 로그인시키고, AndroidManifest에 등록된 AuthCodeHandlerActivity로 결과를 되돌려준다.
    // reauth=true면 이미 로그인돼 있어도 계정 확인을 다시 받는다.
    private fun loginWithKakaoAccount(reauth: Boolean = false) {
        val prompts = if (reauth) listOf(Prompt.LOGIN) else null
        UserApiClient.instance.loginWithKakaoAccount(this, prompts = prompts) { token, error ->
            if (error != null) {
                notifyJs(success = false, message = error.message ?: "카카오 로그인 실패")
            } else if (token != null) {
                notifyAccessToken(token.accessToken)
            }
        }
    }

    // 카카오 access token만 JS로 넘기고, 실제 신원 검증(카카오 고유 ID 조회) 및 자체 JWT
    // 발급은 백엔드(/auth/kakao/token)가 담당한다 — 네이티브에서 UserApiClient.me()를
    // 한 번 더 호출할 필요가 없다.
    private fun notifyAccessToken(accessToken: String) {
        val payload = JSONObject().apply { put("accessToken", accessToken) }
        notifyJs(success = true, message = payload.toString())
    }

    private fun notifyJs(success: Boolean, message: String) {
        // 줄바꿈/따옴표가 섞여도 JS 문자열이 깨지지 않도록 모두 이스케이프한다.
        val escaped = message
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", "\\n")
            .replace("\r", "\\r")
        val js = "window.onNativeKakaoLoginResult($success, '$escaped');"
        runOnUiThread { webView.evaluateJavascript(js, null) }
    }
}
