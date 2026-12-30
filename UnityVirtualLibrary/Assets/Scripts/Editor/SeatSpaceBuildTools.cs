using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

public static class SeatSpaceBuildTools
{
    private static string RepositoryRoot => Path.GetFullPath(Path.Combine(Application.dataPath, "..", ".."));
    private const string RuntimeMaterialAssetPath = "Assets/Resources/SeatSpaceRuntimeMaterial.mat";

    [MenuItem("SeatSpace/Build WebGL for React")]
    public static void BuildWebGLForReact()
    {
        Build(BuildTarget.WebGL, Path.Combine(RepositoryRoot, "public", "unity"));
    }

    [MenuItem("SeatSpace/Build WebGL to Staging")]
    public static void BuildWebGLToStaging()
    {
        // Keep an incomplete build away from the website's currently served bundle.
        Build(BuildTarget.WebGL, Path.Combine(RepositoryRoot, "tmp", "UnityWebGLStaging"));
    }

    [MenuItem("SeatSpace/Build LAN WebGL to new staging folder")]
    public static void BuildLanWebGL()
    {
        var root = RepositoryRoot;
        var drive = new DriveInfo(Path.GetPathRoot(root));
        if (drive.AvailableFreeSpace < 5L * 1024 * 1024 * 1024)
            throw new System.InvalidOperationException("At least 5 GiB free is required for a staged LAN build.");
        var output = Path.Combine(root, "tmp", "UnityWebGLLan-" + System.DateTime.UtcNow.ToString("yyyyMMdd-HHmmss"));
        if (Directory.Exists(output)) throw new System.InvalidOperationException("Staging folder already exists.");
        Debug.Log("SeatSpace LAN staging output: " + output);
        Build(BuildTarget.WebGL, output);
    }

    [MenuItem("SeatSpace/Build navigation WebGL staging")]
    public static void BuildNavigationWebGL()
    {
        var tempRoot = Path.GetFullPath(Path.Combine(RepositoryRoot, "tmp"));
        var output = System.Environment.GetEnvironmentVariable("SEATSPACE_NAVIGATION_OUTPUT")
            ?? Path.Combine(tempRoot, "UnityWebGLNavigationStaging");
        output = Path.GetFullPath(output);
        if (!output.StartsWith(tempRoot + Path.DirectorySeparatorChar, System.StringComparison.OrdinalIgnoreCase))
            throw new System.InvalidOperationException("Navigation staging must be inside the repository tmp folder.");
        if (Directory.Exists(output) && Directory.GetFileSystemEntries(output).Length != 0)
            throw new System.InvalidOperationException("Navigation staging already exists. Preserve it and choose a new output path before building.");
        Build(BuildTarget.WebGL, output);
    }

    [MenuItem("SeatSpace/Build Windows desktop demo")]
    public static void BuildWindowsDemo()
    {
        Build(BuildTarget.StandaloneWindows64, Path.Combine(RepositoryRoot, "UnityVirtualLibrary", "Builds", "Windows"));
    }

    private static void Build(BuildTarget target, string outputDirectory)
    {
        EnsureRuntimeMaterial();
        var scenes = new System.Collections.Generic.List<string>();
        foreach (var scene in EditorBuildSettings.scenes)
            if (scene.enabled) scenes.Add(scene.path);
        if (scenes.Count == 0)
        {
            EditorUtility.DisplayDialog("SeatSpace build", "Enable at least one scene in Build Settings first.", "OK");
            return;
        }

        Directory.CreateDirectory(outputDirectory);
        PlayerSettings.productName = "SeatSpaceVirtualLibrary";
        var location = target == BuildTarget.WebGL
            ? outputDirectory
            : Path.Combine(outputDirectory, "SeatSpaceVirtualLibrary.exe");
        var options = new BuildPlayerOptions
        {
            scenes = scenes.ToArray(),
            locationPathName = location,
            target = target,
            options = BuildOptions.None,
        };
        var report = BuildPipeline.BuildPlayer(options);
        var success = report.summary.result == BuildResult.Succeeded;
        var message = success
            ? "Build complete:\n" + location
            : "Build did not complete. Check the Unity Console for the first error.";
        Debug.Log("SeatSpace: " + message);
        if (Application.isBatchMode)
        {
            if (!success) throw new System.InvalidOperationException(message);
            return;
        }
        EditorUtility.DisplayDialog("SeatSpace build", message, "OK");
    }

    private static void EnsureRuntimeMaterial()
    {
        if (!AssetDatabase.IsValidFolder("Assets/Resources"))
            AssetDatabase.CreateFolder("Assets", "Resources");

        // Procedural objects only need stable solid colours. URP/Lit triggers a
        // sampler-format failure on some WebGL implementations (including
        // Chromium's software WebGL path), while URP/Unlit is portable and keeps
        // the reference layout clearly visible.
        var shader = Shader.Find("Universal Render Pipeline/Unlit");
        if (shader == null)
            throw new System.InvalidOperationException("The Universal Render Pipeline/Unlit shader is unavailable.");

        var material = AssetDatabase.LoadAssetAtPath<Material>(RuntimeMaterialAssetPath);
        if (material == null)
        {
            material = new Material(shader) { name = "SeatSpaceRuntimeMaterial", enableInstancing = true };
            AssetDatabase.CreateAsset(material, RuntimeMaterialAssetPath);
        }
        else if (material.shader != shader)
        {
            material.shader = shader;
            material.enableInstancing = true;
            EditorUtility.SetDirty(material);
        }
        AssetDatabase.SaveAssets();
    }
}
