using System;
using System.Collections.Generic;
using System.Globalization;
#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif
using UnityEngine;
using UnityEngine.XR.Interaction.Toolkit;
using UnityEngine.XR.Interaction.Toolkit.Inputs;
using UnityEngine.XR.Interaction.Toolkit.Interactables;

public sealed class SeatSpaceRuntime : MonoBehaviour
{
    private SeatSpaceApiClient api;
    private ProceduralLibraryGenerator generator;
    private Camera viewCamera;
    private SeatSpacePlayerController player;
    private SeatSpacePlayerController xrPlayer;
    private SeatInteractable selectedSeat;
    private XRInteractionManager xrInteractionManager;
    private GameObject xrRig;
    private GameObject xrSimulator;
    private GameObject xrSeatPanel;
    private TextMesh xrSeatDetails;
    private TextMesh xrBookLabel;
    private TextMesh xrCancelLabel;
    private TextMesh xrTimeLabel;
    private TextMesh xrDurationLabel;
    private bool xrCancelAwaitingConfirmation;
    private bool overviewVisible;
    private bool simulatedVrVisible;
    private bool hudVisible = true;
    private bool hudVisibleBeforeOverview = true;
    private string signInId = "";
    private string signInPassword = "";
    private string bookingStartInput;
    private int bookingDurationIndex = 1;
    private DateTimeOffset loadedAvailabilityStart;
    private DateTimeOffset loadedAvailabilityEnd;
    private string confirmCancelBookingId;
    private Vector3 savedPlayerPosition;
    private Quaternion savedPlayerRotation;
    private Vector3 savedCameraLocalPosition;
    private Quaternion savedCameraLocalRotation;
    private string statusMessage = "Loading the third-floor layout…";
    private int activeFloorNumber = 3;
    private bool hasBuiltLayout;
    private SeatNavigationRoute navigationRoute;
    private string navigationBookingId;
    private string navigationStart = "entrance";
    private GameObject routeVisual;
    private int navigationStep;
    private bool navigationStarted;
    private bool navigationTurnApplied;
    private bool placeAtRouteStart;
    private string currentLayoutVersion;
    private const float PanelWidth = 360f;
#if UNITY_WEBGL && !UNITY_EDITOR
    private Rect floorPickerRect;
    private Rect compactPanelRect;
    private Vector2 compactScroll;
#endif
#if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")]
    private static extern void SeatSpaceSimulationModeChanged(int enabled);
    [DllImport("__Internal")]
    private static extern void SeatSpaceAnnounceLayoutBridge();
    [DllImport("__Internal")]
    private static extern void SeatSpaceAnnounceNavigationBridge();
    [DllImport("__Internal")]
    private static extern void SeatSpaceNavigationStatus(string bookingId, string status, string message);

    private void Start() { SeatSpaceAnnounceLayoutBridge(); SeatSpaceAnnounceNavigationBridge(); }
#endif

    [Serializable]
    private sealed class HostNavigationRequest { public string bookingId, start; }

    // The host sends only a booking reference. The API resolves the owned destination.
    public void ReceiveNavigationFromHost(string json)
    {
        HostNavigationRequest request;
        try { request = JsonUtility.FromJson<HostNavigationRequest>(json); }
        catch (Exception) { return; }
        if (request == null || !Guid.TryParse(request.bookingId, out _) || string.IsNullOrWhiteSpace(request.start) || request.start.Length > 200) return;
        var sameRequest = navigationBookingId == request.bookingId && navigationStart == request.start;
        navigationBookingId = request.bookingId;
        ReportNavigation("received", "Booking reference received from the website.");
        if (sameRequest) return;
        api.InvalidateRouteRequests();
        ClearRouteVisual();
        navigationRoute = null;
        navigationStarted = false;
        navigationStart = request.start;
        placeAtRouteStart = true;
        api.LoadRoute(navigationBookingId, navigationStart);
    }

    private void ReportNavigation(string status, string message)
    {
        statusMessage = message;
#if UNITY_WEBGL && !UNITY_EDITOR
        SeatSpaceNavigationStatus(navigationBookingId ?? "", status, message);
#endif
    }

    private static string NavigationTableLabel(SeatNavigationRoute route)
    {
        return string.IsNullOrWhiteSpace(route.tableLabel) ? route.tableId : route.tableLabel;
    }

    // Called by the website iframe after an administrator changes a floor.
    public void RefreshLayoutFromHost(string floor)
    {
        if (api != null && int.TryParse(floor, out var number) && number == api.FloorNumber)
            api.LoadLayout();
    }
    private static readonly int[] BookingDurationsMinutes = { 30, 60, 120, 180, 240 };

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    private static void StartSeatSpace()
    {
        if (FindFirstObjectByType<SeatSpaceRuntime>() != null) return;
        var host = new GameObject("SeatSpace Virtual Library");
        DontDestroyOnLoad(host);
        host.AddComponent<SeatSpaceRuntime>();
    }

    private void Awake()
    {
        ConfigureSceneLighting();
        xrInteractionManager = gameObject.AddComponent<XRInteractionManager>();
        CreatePlayer();
        generator = new GameObject("Generated library floor").AddComponent<ProceduralLibraryGenerator>();
        generator.transform.SetParent(transform, false);
        api = gameObject.AddComponent<SeatSpaceApiClient>();
        api.LayoutLoaded += OnLayoutLoaded;
        api.AvailabilityLoaded += OnAvailabilityLoaded;
        api.RouteLoaded += OnRouteLoaded;
        api.RouteFailed += message =>
        {
            ClearRouteVisual();
            navigationRoute = null;
            navigationStarted = false;
            ReportNavigation("error", message);
        };
        api.BookingCompleted += booking =>
        {
            navigationBookingId = booking.id;
            navigationStart = "current";
            placeAtRouteStart = false;
            ClearRouteVisual();
            var root = simulatedVrVisible && xrRig != null ? xrRig.transform : player.transform;
            ReportNavigation("loading", "Checking the route to your confirmed seat…");
            api.LoadRouteFromPosition(booking.id, activeFloorNumber, root.position);
        };
        api.BookingsLoaded += VerifyNavigationBooking;
        api.LayoutConnectionLost += () =>
        {
            if (navigationRoute == null) return;
            navigationRoute = null;
            navigationStarted = false;
            ClearRouteVisual();
            statusMessage = "Navigation paused because the layout connection was lost. Retry when the API is available.";
        };
        api.MessageChanged += message => statusMessage = message;
        api.CheckSession();
        api.LoadLayout();
        // The API verifies booking ownership and validates the mapped start.
        if (Uri.TryCreate(Application.absoluteURL, UriKind.Absolute, out var page))
        {
            foreach (var part in page.Query.TrimStart('?').Split('&'))
            {
                if (part.StartsWith("bookingId=", StringComparison.Ordinal))
                    navigationBookingId = Uri.UnescapeDataString(part.Substring("bookingId=".Length));
                if (part.StartsWith("start=", StringComparison.Ordinal))
                    navigationStart = Uri.UnescapeDataString(part.Substring("start=".Length));
            }
        }
        if (!string.IsNullOrEmpty(navigationBookingId)) { placeAtRouteStart = true; api.LoadRoute(navigationBookingId, navigationStart); }
        InvokeRepeating(nameof(RefreshSeats), 30f, 30f);
        InvokeRepeating(nameof(RefreshNavigationBooking), 30f, 30f);
        bookingStartInput = DateTime.Now.AddMinutes(15).ToString("yyyy-MM-dd HH:mm");
    }

    private void ConfigureSceneLighting()
    {
        foreach (var light in FindObjectsByType<Light>(FindObjectsSortMode.None)) light.enabled = false;
        RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
        RenderSettings.ambientLight = new Color(0.55f, 0.53f, 0.48f);
        RenderSettings.fog = false;
    }

    private void CreatePlayer()
    {
        foreach (var oldCamera in FindObjectsByType<Camera>(FindObjectsSortMode.None))
        {
            oldCamera.enabled = false;
            var oldListener = oldCamera.GetComponent<AudioListener>();
            if (oldListener != null) oldListener.enabled = false;
        }
        var root = new GameObject("Student explorer");
        root.transform.position = new Vector3(2.48f, 0.05f, -5.9f);
        var controller = root.AddComponent<CharacterController>();
        controller.height = 1.78f;
        controller.radius = SeatSpacePlayerController.ExplorerRadius;
        controller.skinWidth = SeatSpacePlayerController.ExplorerSkinWidth;
        controller.center = new Vector3(0f, 0.89f, 0f);
        controller.stepOffset = 0.28f;
        controller.slopeLimit = 45f;

        var cameraObject = new GameObject("First-person camera");
        cameraObject.transform.SetParent(root.transform, false);
        cameraObject.transform.localPosition = new Vector3(0f, 1.62f, 0f);
        viewCamera = cameraObject.AddComponent<Camera>();
        viewCamera.tag = "MainCamera";
        viewCamera.fieldOfView = 76f;
        viewCamera.nearClipPlane = 0.04f;
        viewCamera.farClipPlane = 180f;
        cameraObject.AddComponent<AudioListener>();
        player = root.AddComponent<SeatSpacePlayerController>();
        player.viewCamera = viewCamera;
    }

    private void OnLayoutLoaded(LibraryLayoutDocument document)
    {
        var previousVersion = currentLayoutVersion;
        currentLayoutVersion = document.layoutVersion;
        var shouldPlaceAtEntrance = !hasBuiltLayout || activeFloorNumber != document.floorNumber;
        if (selectedSeat != null) SelectSeat(null);
        activeFloorNumber = document.floorNumber;
        generator.Build(document);
        hasBuiltLayout = true;
        foreach (var seat in generator.Seats)
            seat.ConfigureXRInteraction(simulatedVrVisible, SelectSeatFromXR);
        Debug.Log("SeatSpace generated floor " + document.floorNumber + ": " + document.tables.Length + " tables, " + generator.Seats.Count + " seats, "
            + (document.layout.walls == null ? 0 : document.layout.walls.Length) + " walls, "
            + (document.layout.doors == null ? 0 : document.layout.doors.Length) + " doors, "
            + (document.layout.shelves == null ? 0 : document.layout.shelves.Length) + " shelf rows.", this);
        if (shouldPlaceAtEntrance && document.layout.entrance != null && document.layout.entrance.pos != null && document.layout.entrance.pos.Length >= 2)
        {
            var entrance = document.layout.entrance.pos;
            PlacePlayerAtEntrance(document, entrance);
        }
        RefreshSeats();
        if (navigationRoute != null && navigationRoute.floorNumber == document.floorNumber)
        {
            if (navigationRoute.layoutVersion == currentLayoutVersion) ActivateNavigationRoute();
            else
            {
                ClearRouteVisual();
                navigationRoute = null;
                if (!string.IsNullOrEmpty(navigationBookingId)) ReloadNavigationRoute();
            }
        }
        else if (previousVersion != null) ClearRouteVisual();
    }

    private void OnRouteLoaded(SeatNavigationRoute route)
    {
        if (route.bookingId != navigationBookingId) return;
        navigationRoute = route;
        navigationStep = 0;
        navigationStarted = false;
        navigationTurnApplied = false;
        ClearRouteVisual();
        if (api.FloorNumber != route.floorNumber) api.SetFloor(route.floorNumber);
        else if (hasBuiltLayout && currentLayoutVersion == route.layoutVersion) ActivateNavigationRoute();
        else api.LoadLayout();
    }

    private void ActivateNavigationRoute()
    {
        if (navigationRoute == null || navigationRoute.floorNumber != activeFloorNumber || navigationRoute.layoutVersion != currentLayoutVersion) return;
        navigationStarted = true;
        if (placeAtRouteStart && navigationRoute.start != null)
        {
            var root = simulatedVrVisible && xrRig != null ? xrRig.transform : player.transform;
            var controller = root.GetComponent<CharacterController>();
            var enabled = controller != null && controller.enabled;
            if (enabled) controller.enabled = false;
            root.position = new Vector3(navigationRoute.start.x, 0.05f, -navigationRoute.start.z);
            if (enabled) controller.enabled = true;
        }
        placeAtRouteStart = false;
        DrawRoute();
        var route = navigationRoute;
        ReportNavigation("ready", "Floor " + route.floorNumber + " · " + NavigationTableLabel(route) + " · seat " + route.seatNumber + " · " + route.seatId + ". Route from " + route.startLabel + ".");
    }

    private void ReloadNavigationRoute()
    {
        if (navigationStart == "current")
        {
            var root = simulatedVrVisible && xrRig != null ? xrRig.transform : player.transform;
            api.LoadRouteFromPosition(navigationBookingId, activeFloorNumber, root.position);
        }
        else api.LoadRoute(navigationBookingId, navigationStart);
    }

    private void RefreshNavigationBooking()
    {
        if (!string.IsNullOrEmpty(navigationBookingId) && api.IsAuthenticated && !api.IsBusy) api.LoadMyBookings();
    }

    private void VerifyNavigationBooking(SeatSpaceBooking[] bookings)
    {
        if (string.IsNullOrEmpty(navigationBookingId)) return;
        foreach (var booking in bookings ?? new SeatSpaceBooking[0])
            if (booking != null && booking.id == navigationBookingId && booking.status == "confirmed"
                && DateTimeOffset.TryParse(booking.endAt, out var end) && end > DateTimeOffset.UtcNow) return;
        api.InvalidateRouteRequests();
        ClearRouteVisual();
        navigationRoute = null;
        navigationStarted = false;
        ReportNavigation("error", "This booking is no longer active. Navigation has been cleared.");
        navigationBookingId = null;
    }

    private void ClearRouteVisual()
    {
        if (routeVisual != null) Destroy(routeVisual);
        routeVisual = null;
    }

    private void DrawRoute()
    {
        ClearRouteVisual();
        if (navigationRoute == null || navigationRoute.floorNumber != activeFloorNumber) return;
        routeVisual = new GameObject("SeatSpace route");
        var line = routeVisual.AddComponent<LineRenderer>();
        var material = Resources.Load<Material>("SeatSpaceRuntimeMaterial");
        if (material != null) line.material = new Material(material) { color = new Color(0.1f, 0.85f, 0.95f) };
        line.startWidth = 0.09f; line.endWidth = 0.09f;
        line.positionCount = navigationRoute.points.Length;
        for (int i = 0; i < navigationRoute.points.Length; i++)
            line.SetPosition(i, new Vector3(navigationRoute.points[i].x, 0.065f, -navigationRoute.points[i].z));
        var start = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        start.name = "Route entrance start";
        start.transform.SetParent(routeVisual.transform, false);
        start.transform.position = new Vector3(navigationRoute.points[0].x, 0.15f, -navigationRoute.points[0].z);
        start.transform.localScale = Vector3.one * 0.22f;
        var startCollider = start.GetComponent<Collider>();
        if (startCollider != null) Destroy(startCollider);
        if (navigationRoute.destination != null)
        {
            var marker = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            marker.name = "Booked seat destination";
            marker.transform.SetParent(routeVisual.transform, false);
            marker.transform.position = new Vector3(navigationRoute.destination.x, 1.35f, -navigationRoute.destination.z);
            marker.transform.localScale = Vector3.one * 0.25f;
            var collider = marker.GetComponent<Collider>();
            if (collider != null) Destroy(collider);
        }
    }

    private static float FindEntryCenter(DoorLayout[] doors, float fallback)
    {
        var sum = 0f;
        var count = 0;
        foreach (var door in doors ?? new DoorLayout[0])
        {
            if (door.id == null || door.id.IndexOf("entry", StringComparison.OrdinalIgnoreCase) < 0) continue;
            sum += door.x;
            count++;
        }
        return count == 0 ? fallback : sum / count;
    }

    private void PlacePlayerAtEntrance(LibraryLayoutDocument document, float[] entrance)
    {
        // Layout coordinates increase downward; world Z uses the opposite sign.
        // Aim from the real entrance toward the nearest interior zone so both
        // the 3rd-floor north entrance and 4th-floor south entrance face inward.
        var entryX = FindEntryCenter(document.layout.doors, entrance[0]);
        var entry = new Vector3(entryX, 0f, -entrance[1]);
        var target = FindNearestInteriorZoneCenter(document.layout.zones, entrance[0], entrance[1]);
        var inward = target.HasValue
            ? new Vector3(target.Value.x - entry.x, 0f, -target.Value.y - entry.z).normalized
            : (document.floorNumber == 4 ? Vector3.forward : Vector3.back);
        if (inward.sqrMagnitude < 0.5f) inward = document.floorNumber == 4 ? Vector3.forward : Vector3.back;

        var spawn = entry + inward * 1.3f;
        spawn.y = 0.05f;
        PlaceRoot(player.transform, spawn, inward);
        if (xrRig != null) PlaceRoot(xrRig.transform, spawn, inward);
    }

    private static Vector2? FindNearestInteriorZoneCenter(FloorZone[] zones, float entryX, float entryY)
    {
        FloorZone nearest = null;
        var nearestDistance = float.MaxValue;
        foreach (var zone in zones ?? new FloorZone[0])
        {
            if (zone == null || string.IsNullOrWhiteSpace(zone.id)) continue;
            var id = zone.id.ToLowerInvariant();
            if (id.Contains("patio") || id.Contains("garden") || id.Contains("bag") ||
                id.Contains("office") || id.Contains("washroom")) continue;
            var dx = zone.x - entryX;
            var dy = zone.z - entryY;
            var distance = dx * dx + dy * dy;
            if (distance >= nearestDistance) continue;
            nearest = zone;
            nearestDistance = distance;
        }
        return nearest == null ? (Vector2?)null : new Vector2(nearest.x, nearest.z);
    }

    private static void PlaceRoot(Transform root, Vector3 position, Vector3 forward)
    {
        var characterController = root.GetComponent<CharacterController>();
        var wasEnabled = characterController != null && characterController.enabled;
        if (wasEnabled) characterController.enabled = false;
        root.SetPositionAndRotation(position, Quaternion.LookRotation(forward, Vector3.up));
        if (wasEnabled) characterController.enabled = true;
    }

    private void RefreshSeats()
    {
        if (api == null) return;
        if (TryGetBookingRange(out var start, out var end)) api.RefreshAvailability(start, end);
        else api.RefreshAvailability();
    }

    private void OnAvailabilityLoaded(SeatStatus[] statuses)
    {
        loadedAvailabilityStart = api.AvailabilityStartAt;
        loadedAvailabilityEnd = api.AvailabilityEndAt;
        var lookup = new Dictionary<string, SeatStatus>();
        foreach (var item in statuses)
            if (!string.IsNullOrEmpty(item.seatId)) lookup[item.seatId] = item;
        foreach (var seat in generator.Seats)
            seat.SetAvailability(lookup.TryGetValue(seat.SeatId, out var value) ? value : null);
    }

    private void Update()
    {
        if (simulatedVrVisible) UpdateXRSeatPanel();
        if (Input.GetKeyDown(KeyCode.F8)) SetSimulatedVR(!simulatedVrVisible);
        if (Input.GetKeyDown(KeyCode.M)) SetOverview(!overviewVisible);
        // H belongs to the XR Device Simulator's hand/controller-mode action.
        // Use F1 for the SeatSpace HUD toggle to avoid overlapping controls.
        if (Input.GetKeyDown(KeyCode.F1)) hudVisible = !hudVisible;
        if (!Input.GetMouseButtonDown(0) || viewCamera == null || generator == null) return;
#if !UNITY_WEBGL || UNITY_EDITOR
        if (simulatedVrVisible) return;
#endif
#if UNITY_WEBGL && !UNITY_EDITOR
        var pointer = new Vector2(Input.mousePosition.x, Screen.height - Input.mousePosition.y);
        if (hudVisible && (floorPickerRect.Contains(pointer) || compactPanelRect.Contains(pointer))) return;
#else
        if (hudVisible && Input.mousePosition.x > Screen.width - PanelWidth - 24f) return;
#endif
        var selectionCamera = simulatedVrVisible && xrRig != null
            ? xrRig.GetComponentInChildren<Camera>() : viewCamera;
        if (selectionCamera == null) return;
        var ray = selectionCamera.ScreenPointToRay(Input.mousePosition);
        if (!Physics.Raycast(ray, out var hit, 80f, Physics.DefaultRaycastLayers, QueryTriggerInteraction.Collide)) return;
        var seat = hit.collider.GetComponentInParent<SeatInteractable>();
        if (seat == null)
        {
            SelectSeat(null);
            return;
        }
        if (!seat.CanSelect)
        {
            statusMessage = seat.SeatId + " is " + seat.Status + " for the displayed time.";
            return;
        }
        SelectSeat(seat);
    }

    private void SelectSeat(SeatInteractable seat)
    {
        if (selectedSeat != null) selectedSeat.SetSelected(false);
        selectedSeat = seat;
        xrCancelAwaitingConfirmation = false;
        if (selectedSeat != null)
        {
            selectedSeat.SetSelected(true);
            statusMessage = selectedSeat.Status == "available"
                ? selectedSeat.SeatId + " is available. Choose Book to reserve it."
                : selectedSeat.SeatId + " availability is not confirmed yet (" + selectedSeat.Status + ").";
        }
    }

    private void SelectSeatFromXR(SeatInteractable seat)
    {
        if (seat != null && seat.CanSelect) SelectSeat(seat);
    }

    // WebGL touch controls call these methods directly; synthetic keyboard and
    // mouse events are not consistently delivered to Unity on mobile browsers.
    public void SetVirtualWalkInput(string value)
    {
        var parts = (value ?? "").Split(',');
        if (parts.Length != 3 || !TryVirtualNumber(parts[0], out var x) ||
            !TryVirtualNumber(parts[1], out var z) || !TryVirtualNumber(parts[2], out var turn)) return;
        if (player != null) player.SetVirtualMovement(x, z, turn);
        if (xrPlayer != null) xrPlayer.SetVirtualMovement(x, z, turn);
    }

    public void AddVirtualLookInput(string value)
    {
        var parts = (value ?? "").Split(',');
        if (parts.Length != 2 || !TryVirtualNumber(parts[0], out var x) || !TryVirtualNumber(parts[1], out var y)) return;
        if (player != null && player.enabled) player.AddVirtualLook(x, y);
        if (xrPlayer != null && xrPlayer.enabled) xrPlayer.AddVirtualLook(x, y);
    }

    private static bool TryVirtualNumber(string value, out float number)
    {
        return float.TryParse(value, System.Globalization.NumberStyles.Float,
            System.Globalization.CultureInfo.InvariantCulture, out number) && !float.IsNaN(number) && !float.IsInfinity(number);
    }

    private void OnGUI()
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        DrawCompactWebGLGui();
        return;
#else
        if (!hudVisible)
        {
            if (player != null) player.keyboardInputEnabled = true;
            if (xrPlayer != null) xrPlayer.keyboardInputEnabled = true;
            if (overviewVisible)
                GUI.Label(new Rect(12f, 10f, 260f, 26f), "TOP-DOWN  ·  M return  ·  F1 controls", MutedStyle());
            return;
        }
        var x = Mathf.Max(12f, Screen.width - PanelWidth - 18f);
        GUILayout.BeginArea(new Rect(x, 16f, PanelWidth, Screen.height - 32f), GUI.skin.box);
        GUILayout.Label("SEATSPACE  /  VIRTUAL LIBRARY", HeaderStyle());
        GUILayout.Label((activeFloorNumber == 3 ? "3rd" : "4th") + " Floor · procedural Unity scene", MutedStyle());
        GUILayout.BeginHorizontal();
        if (GUILayout.Toggle(api.FloorNumber == 3, "3rd Floor", GUI.skin.button)) api.SetFloor(3);
        if (GUILayout.Toggle(api.FloorNumber == 4, "4th Floor", GUI.skin.button)) api.SetFloor(4);
        GUILayout.EndHorizontal();
        GUILayout.Space(8f);
        GUILayout.Label(overviewVisible
            ? "Top-down validation view · click a chair to select"
            : "WASD or arrows to move | Q/E to turn | hold right mouse to look | click a chair to select", BodyStyle());
        GUILayout.Label("M toggles top-down view · F1 hides this panel", MutedStyle());
        if (!overviewVisible) GUILayout.Label(simulatedVrVisible ? "Alt to move faster | arrows move simulated devices | colliders keep you inside walkable spaces" : "Left Shift to move faster | colliders keep you inside walkable spaces", MutedStyle());
        GUILayout.Space(10f);
        if (GUILayout.Button(simulatedVrVisible ? "Return to desktop mode (F8)" : "Enter simulated VR (F8)", GUILayout.Height(34f)))
            SetSimulatedVR(!simulatedVrVisible);
        if (simulatedVrVisible)
        {
            GUILayout.Label("XR Device Simulator controls", MutedStyle());
            GUILayout.Label("WASD or arrows to move | Q/E to turn | hold right mouse and move mouse to look", MutedStyle());
            GUILayout.Label("Arrow keys move the selected simulated device | Q/E up/down | T/Y select a controller", MutedStyle());
            GUILayout.Label("Hold Left Shift / Space and move mouse to aim | left mouse triggers | Tab cycles devices | H switches hand/controller mode", MutedStyle());
        }
        GUILayout.Space(6f);
        if (GUILayout.Button(overviewVisible ? "Return to walk mode" : "Show top-down layout")) SetOverview(!overviewVisible);
        if (GUILayout.Button("Refresh availability")) api.RefreshAvailability();
        if (navigationRoute == null && !string.IsNullOrEmpty(navigationBookingId) && GUILayout.Button("Retry booked-seat route"))
            ReloadNavigationRoute();
        if (navigationRoute != null && navigationRoute.floorNumber == activeFloorNumber)
        {
            GUILayout.Space(8f);
            GUILayout.Label("BOOKED SEAT ROUTE", MutedStyle());
            GUILayout.Label(NavigationTableLabel(navigationRoute) + " · " + navigationRoute.seatId, BodyStyle());
            if (!navigationStarted)
            {
                GUILayout.Label("Walk to " + navigationRoute.startLabel + " and confirm your starting point.", MutedStyle());
                if (hasBuiltLayout && currentLayoutVersion == navigationRoute.layoutVersion && GUILayout.Button("Confirm starting point"))
                { navigationStarted = true; DrawRoute(); }
            }
            else GUILayout.Label("Follow the cyan line to the seat approach.", MutedStyle());
            if (navigationStarted && navigationRoute.steps != null && navigationStep < navigationRoute.steps.Length)
            {
                var step = navigationRoute.steps[navigationStep];
                GUILayout.Label(step.instruction + " · " + step.distance.ToString("0.0") + " m", BodyStyle());
                if (!navigationTurnApplied && Mathf.Abs(step.turnDegrees) >= 20f && GUILayout.Button(step.instruction))
                {
                    var root = simulatedVrVisible && xrRig != null ? xrRig.transform : player.transform;
                    root.Rotate(Vector3.up, step.turnDegrees, Space.World);
                    navigationTurnApplied = true;
                }
                if (GUILayout.Button("Next instruction")) { navigationStep++; navigationTurnApplied = false; }
            }
            else if (navigationStarted) GUILayout.Label("End of instructions. Look for the marked seat.", BodyStyle());
            if (navigationStarted && GUILayout.Button("Restart route instructions")) { navigationStep = 0; navigationTurnApplied = false; }
            if (GUILayout.Button("Stop navigation")) { navigationRoute = null; navigationBookingId = null; navigationStarted = false; ClearRouteVisual(); }
        }
        GUILayout.Space(6f);
        if (selectedSeat != null)
        {
            GUILayout.Label("Selected seat", MutedStyle());
            GUILayout.Label(selectedSeat.SeatId, HeaderStyle());
            GUILayout.Label("Table: " + selectedSeat.TableId, MutedStyle());
            GUILayout.Label("Status for selected time: " + StatusLabel(selectedSeat.Status), BodyStyle());
            if (selectedSeat.Status == "booked")
                GUILayout.Label("Reserved " + FormatRange(selectedSeat.ReservationStartAt, selectedSeat.ReservationEndAt), MutedStyle());
            if (selectedSeat.Status == "occupied")
                GUILayout.Label("Checked in now " + FormatRange(selectedSeat.CurrentStartAt, selectedSeat.CurrentEndAt), MutedStyle());
            var owned = FindOwnedBooking(selectedSeat.SeatId);
            if (owned != null)
            {
                GUILayout.Label("Your reservation: " + FormatRange(owned.startAt, owned.endAt), MutedStyle());
                if (CanCancel(owned) && confirmCancelBookingId != owned.id)
                    if (GUILayout.Button("Cancel my reservation", GUILayout.Height(32f))) confirmCancelBookingId = owned.id;
            }
            GUILayout.Space(5f);
            GUILayout.Label("Reservation date and time (local)", MutedStyle());
            GUI.SetNextControlName("SeatSpaceInputBookingStart");
            bookingStartInput = GUILayout.TextField(bookingStartInput ?? "", GUILayout.Height(28f));
            GUILayout.Label("Format: YYYY-MM-DD HH:MM", MutedStyle());
            var nextDurationIndex = GUILayout.SelectionGrid(bookingDurationIndex, new[] { "30m", "1h", "2h", "3h", "4h" }, 5);
            if (nextDurationIndex != bookingDurationIndex)
            {
                bookingDurationIndex = nextDurationIndex;
                statusMessage = "Duration set to " + BookingDurationsMinutes[bookingDurationIndex] + " minutes. Checking availability.";
                RefreshSeats();
            }
            if (GUILayout.Button("Check availability for this time", GUILayout.Height(30f)))
            {
                if (TryGetBookingRange(out var chosenStart, out var chosenEnd)) api.RefreshAvailability(chosenStart, chosenEnd);
                else statusMessage = "Enter a valid future date and time in YYYY-MM-DD HH:MM format.";
            }
            var checkedWindow = TryGetBookingRange(out var start, out var end)
                && Math.Abs((loadedAvailabilityStart - start).TotalSeconds) < 1
                && Math.Abs((loadedAvailabilityEnd - end).TotalSeconds) < 1;
            GUI.enabled = !api.IsBusy && api.IsAuthenticated && selectedSeat.Status == "available" && checkedWindow;
            if (GUILayout.Button(api.IsBusy ? "Please wait…" : "Book this seat", GUILayout.Height(36f)))
                api.BookSeat(selectedSeat.SeatId, start, end);
            GUI.enabled = true;
            if (!api.IsAuthenticated) GUILayout.Label("Sign in below to reserve seats.", MutedStyle());
            else if (!checkedWindow) GUILayout.Label("Check availability for the chosen date and time before booking.", MutedStyle());
            else if (selectedSeat.Status != "available") GUILayout.Label("This seat cannot be booked for that interval.", MutedStyle());
            GUILayout.Space(4f);
            if (GUILayout.Button("Clear selection")) SelectSeat(null);
        }
        GUILayout.Space(10f);
        GUILayout.Label(api.IsAuthenticated ? "ACCOUNT" : "STUDENT SIGN IN", MutedStyle());
        if (!api.IsAuthenticated)
        {
            GUILayout.Label("USN or RVCE email", MutedStyle());
            GUI.SetNextControlName("SeatSpaceInputLoginId");
            signInId = GUILayout.TextField(signInId, GUILayout.Height(28f));
            GUI.SetNextControlName("SeatSpaceInputLoginPassword");
            signInPassword = GUILayout.PasswordField(signInPassword, '*', GUILayout.Height(28f));
            GUI.enabled = !api.IsBusy && !string.IsNullOrWhiteSpace(signInId) && !string.IsNullOrEmpty(signInPassword);
            if (GUILayout.Button(api.IsBusy ? "Please wait…" : "Sign in", GUILayout.Height(32f)))
            {
                api.SignIn(signInId, signInPassword);
                signInPassword = "";
            }
            GUI.enabled = true;
            GUILayout.Label("Create an account on the SeatSpace website first.", MutedStyle());
        }
        else
        {
            GUILayout.Label(api.CurrentUser.displayName + "  ·  " + api.CurrentUser.email, BodyStyle());
            if (GUILayout.Button("Refresh my bookings")) api.LoadMyBookings();
            foreach (var booking in api.MyBookings)
            {
                if (booking == null) continue;
                GUILayout.BeginHorizontal(GUI.skin.box);
                GUILayout.Label(booking.seatId + "  ·  " + booking.status, BodyStyle());
                if (booking.status == "confirmed" && GUILayout.Button("Navigate", GUILayout.Width(78f)))
                {
                    navigationBookingId = booking.id;
                    navigationStart = "entrance";
                    placeAtRouteStart = true;
                    api.LoadRoute(booking.id, navigationStart);
                }
                if (CanCancel(booking))
                    if (GUILayout.Button("Cancel", GUILayout.Width(70f))) confirmCancelBookingId = booking.id;
                GUILayout.EndHorizontal();
            }
            if (!string.IsNullOrWhiteSpace(confirmCancelBookingId))
            {
                GUILayout.Label("Cancel this reservation? The seat will be released.", BodyStyle());
                GUILayout.BeginHorizontal();
                if (GUILayout.Button("Confirm cancellation"))
                {
                    api.CancelBooking(confirmCancelBookingId);
                    confirmCancelBookingId = null;
                }
                if (GUILayout.Button("Keep reservation")) confirmCancelBookingId = null;
                GUILayout.EndHorizontal();
            }
            if (GUILayout.Button("Sign out")) api.SignOut();
        }
        GUILayout.Space(8f);
        GUILayout.Label(statusMessage, BodyStyle());
        GUILayout.EndArea();
        var focusedControl = GUI.GetNameOfFocusedControl();
        var canMove = string.IsNullOrEmpty(focusedControl) || !focusedControl.StartsWith("SeatSpaceInput", StringComparison.Ordinal);
        if (player != null) player.keyboardInputEnabled = canMove;
        if (xrPlayer != null) xrPlayer.keyboardInputEnabled = canMove;
#endif
    }

#if UNITY_WEBGL && !UNITY_EDITOR
    // The WebGL player uses a small floor selector and a temporary, scrollable
    // booking card. The full desktop Editor HUD remains available for debugging.
    private void DrawCompactWebGLGui()
    {
        floorPickerRect = new Rect(0, 0, 0, 0);
        compactPanelRect = new Rect(0, 0, 0, 0);
        if (player != null) player.keyboardInputEnabled = true;
        if (xrPlayer != null) xrPlayer.keyboardInputEnabled = true;
        if (!hudVisible || api == null) return;

        var buttonStyle = new GUIStyle(GUI.skin.button) { fontSize = 16 };
        var width = Mathf.Min(300f, Screen.width - 24f);
        floorPickerRect = new Rect((Screen.width - width) / 2f, 8f, width, 44f);
        var half = width / 2f;
        var previousColor = GUI.backgroundColor;
        GUI.backgroundColor = activeFloorNumber == 3 ? new Color(0.45f, 0.85f, 0.68f) : Color.white;
        if (GUI.Button(new Rect(floorPickerRect.x, 8f, half - 2f, 44f), "3rd floor", buttonStyle))
        { SelectSeat(null); api.SetFloor(3); }
        GUI.backgroundColor = activeFloorNumber == 4 ? new Color(0.45f, 0.85f, 0.68f) : Color.white;
        if (GUI.Button(new Rect(floorPickerRect.x + half + 2f, 8f, half - 2f, 44f), "4th floor", buttonStyle))
        { SelectSeat(null); api.SetFloor(4); }
        GUI.backgroundColor = previousColor;

        var hasRoute = navigationRoute != null && navigationRoute.floorNumber == activeFloorNumber;
        if (selectedSeat == null && !hasRoute) return;
        var panelWidth = Mathf.Min(390f, Screen.width - 20f);
        var panelHeight = Mathf.Min(440f, Screen.height - 68f);
        if (panelHeight < 70f) return;
        compactPanelRect = new Rect((Screen.width - panelWidth) / 2f, 60f, panelWidth, panelHeight);
        GUILayout.BeginArea(compactPanelRect, GUI.skin.box);
        compactScroll = GUILayout.BeginScrollView(compactScroll);
        if (selectedSeat != null)
        {
            GUILayout.Label("Seat " + selectedSeat.SeatId, HeaderStyle());
            GUILayout.Label("Table " + selectedSeat.TableId + " · " + (activeFloorNumber == 3 ? "3rd" : "4th") + " floor", BodyStyle());
            GUILayout.Label(StatusLabel(selectedSeat.Status), BodyStyle());
            var owned = FindOwnedBooking(selectedSeat.SeatId);
            if (owned != null)
            {
                GUILayout.Label("Your reservation: " + FormatRange(owned.startAt, owned.endAt), BodyStyle());
                if (CanCancel(owned) && confirmCancelBookingId != owned.id && GUILayout.Button("Cancel my reservation", buttonStyle))
                    confirmCancelBookingId = owned.id;
                if (confirmCancelBookingId == owned.id)
                {
                    GUILayout.Label("Cancel this reservation?", BodyStyle());
                    if (GUILayout.Button("Confirm cancellation", buttonStyle)) { api.CancelBooking(owned.id); confirmCancelBookingId = null; }
                    if (GUILayout.Button("Keep reservation", buttonStyle)) confirmCancelBookingId = null;
                }
            }
            GUILayout.Label("Start time (local · YYYY-MM-DD HH:MM)", BodyStyle());
            GUI.SetNextControlName("SeatSpaceInputBookingStart");
            bookingStartInput = GUILayout.TextField(bookingStartInput ?? "", GUILayout.Height(34f));
            var duration = GUILayout.SelectionGrid(bookingDurationIndex, new[] { "30m", "1h", "2h", "3h", "4h" }, 3);
            if (duration != bookingDurationIndex) { bookingDurationIndex = duration; RefreshSeats(); }
            if (GUILayout.Button("Check availability", buttonStyle))
            {
                if (TryGetBookingRange(out var checkStart, out var checkEnd)) api.RefreshAvailability(checkStart, checkEnd);
                else statusMessage = "Enter a valid future date and time.";
            }
            var checkedWindow = TryGetBookingRange(out var start, out var end)
                && Math.Abs((loadedAvailabilityStart - start).TotalSeconds) < 1
                && Math.Abs((loadedAvailabilityEnd - end).TotalSeconds) < 1;
            GUI.enabled = !api.IsBusy && api.IsAuthenticated && selectedSeat.Status == "available" && checkedWindow;
            if (GUILayout.Button("Book this seat", buttonStyle)) api.BookSeat(selectedSeat.SeatId, start, end);
            GUI.enabled = true;
            if (!api.IsAuthenticated)
            {
                GUILayout.Label("Sign in on the SeatSpace website to book.", BodyStyle());
            }
            else if (!checkedWindow) GUILayout.Label("Check availability for your chosen time.", BodyStyle());
            GUILayout.Label(statusMessage, BodyStyle());
            if (GUILayout.Button("Close seat details", buttonStyle)) { SelectSeat(null); compactScroll = Vector2.zero; }
        }
        if (hasRoute)
        {
            GUILayout.Label("Booked seat route · " + navigationRoute.seatId, HeaderStyle());
            if (!navigationStarted)
            {
                GUILayout.Label("Walk to " + navigationRoute.startLabel + " and confirm your starting point.", BodyStyle());
                if (hasBuiltLayout && currentLayoutVersion == navigationRoute.layoutVersion && GUILayout.Button("Confirm starting point", buttonStyle))
                { navigationStarted = true; DrawRoute(); }
            }
            else if (navigationRoute.steps != null && navigationStep < navigationRoute.steps.Length)
            {
                var step = navigationRoute.steps[navigationStep];
                GUILayout.Label(step.instruction + " · " + step.distance.ToString("0.0") + " m", BodyStyle());
                if (!navigationTurnApplied && Mathf.Abs(step.turnDegrees) >= 20f && GUILayout.Button(step.instruction, buttonStyle))
                {
                    var root = simulatedVrVisible && xrRig != null ? xrRig.transform : player.transform;
                    root.Rotate(Vector3.up, step.turnDegrees, Space.World);
                    navigationTurnApplied = true;
                }
                if (GUILayout.Button("Next instruction", buttonStyle)) { navigationStep++; navigationTurnApplied = false; }
            }
            else GUILayout.Label("Look for the marked seat.", BodyStyle());
            if (GUILayout.Button("Stop navigation", buttonStyle))
            { navigationRoute = null; navigationBookingId = null; navigationStarted = false; ClearRouteVisual(); }
        }
        GUILayout.EndScrollView();
        GUILayout.EndArea();
        var focused = GUI.GetNameOfFocusedControl();
        var canMove = string.IsNullOrEmpty(focused) || !focused.StartsWith("SeatSpaceInput", StringComparison.Ordinal);
        if (player != null) player.keyboardInputEnabled = canMove;
        if (xrPlayer != null) xrPlayer.keyboardInputEnabled = canMove;
    }
#endif

    private static bool CanCancel(SeatSpaceBooking booking)
    {
        return booking != null
            && booking.status == "confirmed"
            && string.IsNullOrEmpty(booking.checkedInAt)
            && DateTime.TryParse(booking.endAt, out var endAt)
            && endAt.ToUniversalTime() > DateTime.UtcNow;
    }

    private SeatSpaceBooking FindOwnedBooking(string seatId)
    {
        foreach (var booking in api.MyBookings)
            if (booking != null && booking.seatId == seatId && CanCancel(booking)) return booking;
        return null;
    }

    private bool TryGetBookingRange(out DateTimeOffset start, out DateTimeOffset end)
    {
        start = default;
        end = default;
        if (!DateTime.TryParseExact(bookingStartInput, "yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AssumeLocal, out var localStart)) return false;
        start = new DateTimeOffset(localStart.ToUniversalTime(), TimeSpan.Zero);
        end = start.AddMinutes(BookingDurationsMinutes[Mathf.Clamp(bookingDurationIndex, 0, BookingDurationsMinutes.Length - 1)]);
        return start > DateTimeOffset.UtcNow.AddMinutes(-1)
            && start <= DateTimeOffset.UtcNow.AddDays(30)
            && end - start <= TimeSpan.FromHours(4);
    }

    private static string StatusLabel(string status)
    {
        return status switch
        {
            "available" => "Available",
            "booked" => "Reserved for this time",
            "occupied" => "Occupied · checked in",
            "unavailable" => "Blocked / unavailable",
            _ => "Unknown"
        };
    }

    private static string FormatRange(string startText, string endText)
    {
        if (!DateTimeOffset.TryParse(startText, out var start) || !DateTimeOffset.TryParse(endText, out var end)) return "time unavailable";
        return start.LocalDateTime.ToString("MMM d, h:mm tt") + " – " + end.LocalDateTime.ToString("h:mm tt");
    }

    private void SetOverview(bool visible)
    {
        if (viewCamera == null || player == null || overviewVisible == visible) return;
        if (visible && simulatedVrVisible) SetSimulatedVR(false);
        overviewVisible = visible;
        if (visible)
        {
            hudVisibleBeforeOverview = hudVisible;
            hudVisible = false;
            savedPlayerPosition = player.transform.position;
            savedPlayerRotation = player.transform.rotation;
            savedCameraLocalPosition = viewCamera.transform.localPosition;
            savedCameraLocalRotation = viewCamera.transform.localRotation;
            player.enabled = false;
            viewCamera.transform.SetParent(null, true);
            viewCamera.orthographic = true;
            viewCamera.orthographicSize = 8.7f;
            viewCamera.transform.position = new Vector3(0f, 28f, 0.3f);
            viewCamera.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            statusMessage = "Top-down view of the current floor. Press M to return.";
            return;
        }

        viewCamera.transform.SetParent(player.transform, false);
        viewCamera.transform.localPosition = savedCameraLocalPosition;
        viewCamera.transform.localRotation = savedCameraLocalRotation;
        viewCamera.orthographic = false;
        player.transform.position = savedPlayerPosition;
        player.transform.rotation = savedPlayerRotation;
        player.enabled = true;
        hudVisible = hudVisibleBeforeOverview;
        statusMessage = "Walk mode restored. Move with arrows or WASD. Turn with Q/E or right-drag.";
    }

    // Browser controls use the same mode switch as the Editor's F8 shortcut.
    public void SetBrowserSimulation(string value)
    {
        if (value != "1" && value != "0") return;
        bool requested = value == "1";
        bool unchanged = simulatedVrVisible == requested;
        SetSimulatedVR(requested);
#if UNITY_WEBGL && !UNITY_EDITOR
        if (unchanged || simulatedVrVisible != requested) SeatSpaceSimulationModeChanged(simulatedVrVisible ? 1 : 0);
#endif
    }

    private void SetSimulatedVR(bool enabled)
    {
        if (simulatedVrVisible == enabled) return;
        if (enabled && overviewVisible) SetOverview(false);
        if (enabled)
        {
            var rigPrefab = Resources.Load<GameObject>("SeatSpaceXR/Starter Assets/Prefabs/XR Origin (XR Rig)");
            var simulatorPrefab = Resources.Load<GameObject>("SeatSpaceXR/XR Device Simulator/XR Device Simulator");
            if (rigPrefab == null || simulatorPrefab == null)
            {
                statusMessage = "The official XR Starter Assets or XR Device Simulator sample could not be loaded.";
                return;
            }

            var startPosition = player.transform.position;
            var startRotation = player.transform.rotation;
            player.enabled = false;
            viewCamera.enabled = false;
            var desktopListener = viewCamera.GetComponent<AudioListener>();
            if (desktopListener != null) desktopListener.enabled = false;

            xrRig = Instantiate(rigPrefab, startPosition, startRotation);
            DisableIncompleteSampleAffordanceSystems(xrRig);
            var xrCamera = xrRig.GetComponentInChildren<Camera>(true);
            if (xrCamera != null)
            {
                xrCamera.tag = "MainCamera";
                xrCamera.enabled = true;
#if UNITY_WEBGL && !UNITY_EDITOR
                // A browser has no headset pose. Let the walk controller own look.
                foreach (var behaviour in xrCamera.GetComponents<Behaviour>())
                    if (behaviour.GetType().Name == "TrackedPoseDriver") behaviour.enabled = false;
#endif
            }
            var xrCharacter = xrRig.GetComponent<CharacterController>();
            if (xrCharacter != null)
            {
                xrCharacter.height = 1.78f;
                xrCharacter.radius = SeatSpacePlayerController.ExplorerRadius;
                xrCharacter.skinWidth = SeatSpacePlayerController.ExplorerSkinWidth;
                xrCharacter.center = new Vector3(0f, 0.89f, 0f);
                xrCharacter.stepOffset = 0.28f;
            }
            xrPlayer = xrRig.AddComponent<SeatSpacePlayerController>();
            xrPlayer.viewCamera = xrCamera;
#if UNITY_WEBGL && !UNITY_EDITOR
            xrPlayer.allowMouseLook = true;
#else
            xrPlayer.allowMouseLook = false; // XR Device Simulator owns headset look.
#endif
            xrPlayer.sprintKey = KeyCode.LeftAlt; // Left Shift manipulates the simulated controller.
            var inputManager = xrRig.GetComponent<InputActionManager>();
            if (inputManager == null) inputManager = xrRig.AddComponent<InputActionManager>();
            if (inputManager.actionAssets == null || inputManager.actionAssets.Count == 0)
            {
                var actions = Resources.Load<UnityEngine.InputSystem.InputActionAsset>("SeatSpaceXR/Starter Assets/XRI Default Input Actions");
                if (actions != null) inputManager.actionAssets = new List<UnityEngine.InputSystem.InputActionAsset> { actions };
            }

            xrSimulator = Instantiate(simulatorPrefab);
#if UNITY_WEBGL && !UNITY_EDITOR
            // The browser supplies its own touch/mouse controls. Keep the simulator
            // running while hiding its overlapping sample instruction panel.
            var simulatorPanel = xrSimulator.transform.Find("XR Device Simulator UI(Clone)");
            if (simulatorPanel != null) simulatorPanel.gameObject.SetActive(false);
#endif
            foreach (var seat in generator.Seats) seat.ConfigureXRInteraction(true, SelectSeatFromXR);
#if !UNITY_WEBGL || UNITY_EDITOR
            if (xrCamera != null) CreateXRSeatPanel(xrCamera.transform);
#endif
            simulatedVrVisible = true;
            statusMessage = "XR simulator active. Aim with the simulated controller ray and select an available seat.";
#if UNITY_WEBGL && !UNITY_EDITOR
            SeatSpaceSimulationModeChanged(1);
#endif
            return;
        }

        foreach (var seat in generator.Seats) seat.ConfigureXRInteraction(false, SelectSeatFromXR);
        if (xrSeatPanel != null) Destroy(xrSeatPanel);
        xrSeatPanel = null;
        xrSeatDetails = null;
        xrBookLabel = null;
        xrCancelLabel = null;
        xrTimeLabel = null;
        xrDurationLabel = null;
        if (player != null && xrRig != null)
            PlaceRoot(player.transform, xrRig.transform.position, xrRig.transform.forward);
        if (xrSimulator != null) Destroy(xrSimulator);
        if (xrRig != null) Destroy(xrRig);
        xrSimulator = null;
        xrRig = null;
        xrPlayer = null;
        if (viewCamera != null)
        {
            viewCamera.tag = "MainCamera";
            viewCamera.enabled = true;
            var desktopListener = viewCamera.GetComponent<AudioListener>();
            if (desktopListener != null) desktopListener.enabled = true;
        }
        if (player != null) player.enabled = true;
        simulatedVrVisible = false;
#if UNITY_WEBGL && !UNITY_EDITOR
        SeatSpaceSimulationModeChanged(0);
#endif
        statusMessage = "Desktop mode restored. Move with arrows or WASD. Turn with Q/E or right-drag.";
    }

    private static GUIStyle HeaderStyle()
    {
        return new GUIStyle(GUI.skin.label) { fontSize = 18, fontStyle = FontStyle.Bold, wordWrap = true };
    }

    private void CreateXRSeatPanel(Transform cameraTransform)
    {
        xrSeatPanel = new GameObject("SeatSpace XR booking panel");
        xrSeatPanel.transform.SetParent(cameraTransform, false);
        xrSeatPanel.transform.localPosition = new Vector3(0.48f, -0.05f, 1.0f);

        var background = GameObject.CreatePrimitive(PrimitiveType.Cube);
        background.name = "Seat details panel background";
        background.transform.SetParent(xrSeatPanel.transform, false);
        background.transform.localScale = new Vector3(0.74f, 0.98f, 0.025f);
        background.transform.localPosition = new Vector3(0f, 0f, 0f);
        background.GetComponent<Renderer>().material.color = new Color(0.035f, 0.055f, 0.085f, 0.96f);
        Destroy(background.GetComponent<Collider>());

        xrSeatDetails = CreateXRText("SeatSpace seat details", xrSeatPanel.transform, new Vector3(0f, 0.43f, 0.02f), 0.025f, TextAnchor.UpperLeft);
        CreateXRButton("Start −15m", xrSeatPanel.transform, new Vector3(-0.16f, 0.12f, 0.045f), () => AdjustBookingStart(-15), new Vector2(0.29f, 0.07f));
        CreateXRButton("Start +15m", xrSeatPanel.transform, new Vector3(0.16f, 0.12f, 0.045f), () => AdjustBookingStart(15), new Vector2(0.29f, 0.07f));
        xrTimeLabel = CreateXRText("Selected booking time", xrSeatPanel.transform, new Vector3(0f, 0.045f, 0.025f), 0.023f, TextAnchor.MiddleCenter);
        CreateXRButton("Duration −", xrSeatPanel.transform, new Vector3(-0.16f, -0.045f, 0.045f), () => AdjustBookingDuration(-1), new Vector2(0.29f, 0.07f));
        CreateXRButton("Duration +", xrSeatPanel.transform, new Vector3(0.16f, -0.045f, 0.045f), () => AdjustBookingDuration(1), new Vector2(0.29f, 0.07f));
        xrDurationLabel = CreateXRText("Selected duration", xrSeatPanel.transform, new Vector3(0f, -0.12f, 0.025f), 0.023f, TextAnchor.MiddleCenter);
        CreateXRButton("Check chosen time", xrSeatPanel.transform, new Vector3(0f, -0.23f, 0.045f), HandleXRCheckAvailability);
        xrBookLabel = CreateXRButton("Book selected seat", xrSeatPanel.transform, new Vector3(0f, -0.34f, 0.045f), HandleXRBook);
        xrCancelLabel = CreateXRButton("Cancel my reservation", xrSeatPanel.transform, new Vector3(0f, -0.45f, 0.045f), HandleXRCancel);
    }

    private TextMesh CreateXRButton(string label, Transform parent, Vector3 position, Action action, Vector2? size = null)
    {
        var button = GameObject.CreatePrimitive(PrimitiveType.Cube);
        button.name = "XR action · " + label;
        button.transform.SetParent(parent, false);
        button.transform.localPosition = position;
        var buttonSize = size ?? new Vector2(0.62f, 0.085f);
        button.transform.localScale = new Vector3(buttonSize.x, buttonSize.y, 0.035f);
        button.GetComponent<Renderer>().material.color = new Color(0.10f, 0.29f, 0.46f);
        var interactable = button.AddComponent<XRSimpleInteractable>();
        interactable.selectEntered.AddListener(_ => action?.Invoke());
        var text = CreateXRText(label, button.transform, new Vector3(0f, 0f, 0.53f), 0.026f, TextAnchor.MiddleCenter);
        text.transform.localScale = new Vector3(1f, 1f, 0.2f);
        return text;
    }

    private static TextMesh CreateXRText(string label, Transform parent, Vector3 position, float size, TextAnchor anchor)
    {
        var textObject = new GameObject(label);
        textObject.transform.SetParent(parent, false);
        textObject.transform.localPosition = position;
        var text = textObject.AddComponent<TextMesh>();
        text.text = label;
        text.anchor = anchor;
        text.alignment = anchor == TextAnchor.UpperLeft ? TextAlignment.Left : TextAlignment.Center;
        text.fontSize = 48;
        text.characterSize = size;
        text.color = Color.white;
        return text;
    }

    private void UpdateXRSeatPanel()
    {
        if (xrSeatDetails == null) return;
        var details = "SEATSPACE | FLOOR " + activeFloorNumber + "\n";
        if (selectedSeat == null)
        {
            details += "Point at a chair and trigger to select it.\n\n" + statusMessage;
            xrBookLabel.text = "Book selected seat";
            xrCancelLabel.text = "Cancel my reservation";
            UpdateXRBookingLabels();
            return;
        }

        details += selectedSeat.SeatId + " · Table " + selectedSeat.TableId + "\n";
        details += StatusLabel(selectedSeat.Status) + "\n";
        if (selectedSeat.Status == "booked") details += FormatRange(selectedSeat.ReservationStartAt, selectedSeat.ReservationEndAt) + "\n";
        if (selectedSeat.Status == "occupied") details += "Checked in: " + FormatRange(selectedSeat.CurrentStartAt, selectedSeat.CurrentEndAt) + "\n";
        if (!api.IsAuthenticated) details += "Sign in in the account panel to book.\n";
        details += "\n" + statusMessage;
        xrSeatDetails.text = details;
        xrBookLabel.text = selectedSeat.Status == "available" ? "Book selected seat" : "Not available for this time";
        var owned = FindOwnedBooking(selectedSeat.SeatId);
        xrCancelLabel.text = owned == null ? "No cancellable booking" : (xrCancelAwaitingConfirmation ? "Confirm cancellation" : "Cancel my reservation");
        UpdateXRBookingLabels();
    }

    private void UpdateXRBookingLabels()
    {
        if (TryGetBookingRange(out var start, out _))
        {
            if (xrTimeLabel != null) xrTimeLabel.text = start.LocalDateTime.ToString("MMM d · h:mm tt");
        }
        if (xrDurationLabel != null)
            xrDurationLabel.text = BookingDurationsMinutes[Mathf.Clamp(bookingDurationIndex, 0, BookingDurationsMinutes.Length - 1)] + " min";
    }

    private void AdjustBookingStart(int minutes)
    {
        if (!DateTime.TryParseExact(bookingStartInput, "yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AssumeLocal, out var localStart))
        {
            statusMessage = "Set the initial date and time in the desktop panel first.";
            return;
        }
        bookingStartInput = localStart.AddMinutes(minutes).ToString("yyyy-MM-dd HH:mm");
        statusMessage = "Time adjusted. Checking seat availability for that interval.";
        RefreshSeats();
    }

    private void AdjustBookingDuration(int direction)
    {
        bookingDurationIndex = Mathf.Clamp(bookingDurationIndex + direction, 0, BookingDurationsMinutes.Length - 1);
        statusMessage = "Duration set to " + BookingDurationsMinutes[bookingDurationIndex] + " minutes. Checking availability.";
        RefreshSeats();
    }

    private void HandleXRCheckAvailability()
    {
        if (TryGetBookingRange(out var start, out var end)) api.RefreshAvailability(start, end);
        else statusMessage = "Enter a valid date and time in the desktop panel first.";
    }

    private void HandleXRBook()
    {
        if (selectedSeat == null) { statusMessage = "Select an individual chair first."; return; }
        if (!api.IsAuthenticated) { statusMessage = "Sign in with your SeatSpace student account first."; return; }
        if (!TryGetBookingRange(out var start, out var end)) { statusMessage = "Set a valid date and time in the desktop panel first."; return; }
        var checkedWindow = Math.Abs((loadedAvailabilityStart - start).TotalSeconds) < 1
            && Math.Abs((loadedAvailabilityEnd - end).TotalSeconds) < 1;
        if (!checkedWindow) { statusMessage = "Check availability for the selected date and time first."; return; }
        if (selectedSeat.Status != "available") { statusMessage = "That seat is not available for the selected interval."; return; }
        api.BookSeat(selectedSeat.SeatId, start, end);
    }

    private void HandleXRCancel()
    {
        if (selectedSeat == null) { statusMessage = "Select the seat with your reservation first."; return; }
        var booking = FindOwnedBooking(selectedSeat.SeatId);
        if (booking == null) { statusMessage = "There is no cancellable reservation for this selected seat."; return; }
        if (!xrCancelAwaitingConfirmation)
        {
            xrCancelAwaitingConfirmation = true;
            statusMessage = "Aim at Confirm cancellation to release " + selectedSeat.SeatId + ".";
            return;
        }
        xrCancelAwaitingConfirmation = false;
        api.CancelBooking(booking.id);
    }

    private static void DisableIncompleteSampleAffordanceSystems(GameObject root)
    {
        // The bundled Starter Assets rig includes optional hand-poke affordance
        // providers whose theme references are absent in this desktop simulator
        // setup. Those sample-only providers spam NullReferenceExceptions every
        // frame; seat highlighting is handled independently by SeatInteractable.
        var disabled = 0;
        foreach (var component in root.GetComponentsInChildren<MonoBehaviour>(true))
        {
            var typeName = component.GetType().FullName ?? "";
            if (!typeName.StartsWith("UnityEngine.XR.Interaction.Toolkit.AffordanceSystem.", StringComparison.Ordinal)) continue;
            component.enabled = false;
            disabled++;
        }
        if (disabled > 0) Debug.Log($"Disabled {disabled} optional Starter Assets affordance components with missing themes.", root);
    }

    private static GUIStyle BodyStyle()
    {
        return new GUIStyle(GUI.skin.label) { fontSize = 14, wordWrap = true };
    }

    private static GUIStyle MutedStyle()
    {
        return new GUIStyle(GUI.skin.label) { fontSize = 12, wordWrap = true, normal = { textColor = new Color(0.72f, 0.76f, 0.82f) } };
    }
}
