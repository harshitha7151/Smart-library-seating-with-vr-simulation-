using System;
using System.Collections;
using System.Collections.Generic;
#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#else
using System.Text;
using UnityEngine.Networking;
#endif

// WebGL requests use the browser's same-origin fetch and its HttpOnly cookie.
// Editor and desktop builds retain UnityWebRequest.
public sealed class SeatSpaceWebRequest : IDisposable
{
    public enum Result { Success, Failure }
    public const string kHttpVerbPOST = "POST";
    public sealed class Buffer { public string text = ""; }
    public Buffer downloadHandler { get; private set; } = new Buffer();
    public Result result { get; private set; } = Result.Failure;
    public long responseCode { get; private set; }
    public int timeout = 20;
    public string body;
    private readonly string url;
    private readonly string method;
    private readonly Dictionary<string, string> headers = new Dictionary<string, string>();
    private string responseCookie;
#if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")] private static extern int SSHttpStart(string url, string method, string body, int timeout);
    [DllImport("__Internal")] private static extern int SSHttpStatus(int id);
    [DllImport("__Internal")] private static extern string SSHttpRead(int id);
    [DllImport("__Internal")] private static extern void SSHttpFree(int id);
    private int requestId;
#endif

    public SeatSpaceWebRequest(string url, string method)
    {
        this.url = url;
        this.method = method;
    }

    public static SeatSpaceWebRequest Get(string url) { return new SeatSpaceWebRequest(url, "GET"); }
    public void SetRequestHeader(string name, string value) { headers[name] = value; }
    public string GetResponseHeader(string name)
    {
        return string.Equals(name, "Set-Cookie", StringComparison.OrdinalIgnoreCase) ? responseCookie : null;
    }

    public IEnumerator SendWebRequest()
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        requestId = SSHttpStart(url, method, body ?? "", timeout);
        if (requestId <= 0) yield break;
        int status;
        while ((status = SSHttpStatus(requestId)) == -1) yield return null;
        responseCode = status;
        downloadHandler.text = SSHttpRead(requestId) ?? "";
        result = status >= 200 && status < 300 ? Result.Success : Result.Failure;
#else
        using (var request = new UnityEngine.Networking.UnityWebRequest(url, method))
        {
            request.downloadHandler = new DownloadHandlerBuffer();
            if (body != null) request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
            foreach (var header in headers) request.SetRequestHeader(header.Key, header.Value);
            request.timeout = timeout;
            yield return request.SendWebRequest();
            responseCode = request.responseCode;
            downloadHandler.text = request.downloadHandler.text ?? "";
            responseCookie = request.GetResponseHeader("Set-Cookie");
            result = request.result == UnityEngine.Networking.UnityWebRequest.Result.Success ? Result.Success : Result.Failure;
        }
#endif
    }

    public void Dispose()
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        if (requestId > 0) { SSHttpFree(requestId); requestId = 0; }
#endif
    }
}
