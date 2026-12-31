using UnityEngine;

[RequireComponent(typeof(CharacterController))]
public sealed class SeatSpacePlayerController : MonoBehaviour
{
    // A narrow virtual capsule lets visitors use the aisles between table edges.
    public const float ExplorerRadius = 0.02f;
    public const float ExplorerSkinWidth = 0.002f;
    public Camera viewCamera;
    public float walkSpeed = 3.2f;
    public float sprintSpeed = 5.0f;
    public float mouseSensitivity = 2.0f;
    public float gravity = 18f;
    public KeyCode sprintKey = KeyCode.LeftShift;
    public bool allowMouseLook = true;
    public bool keyboardInputEnabled = true;

    private CharacterController controller;
    private float pitch;
    private Vector3 virtualMovement;

    public void SetVirtualMovement(float strafe, float forward, float turn)
    {
        virtualMovement = new Vector3(Mathf.Clamp(strafe, -1f, 1f), Mathf.Clamp(forward, -1f, 1f), Mathf.Clamp(turn, -1f, 1f));
    }

    public void AddVirtualLook(float horizontal, float vertical)
    {
        if (viewCamera == null || !allowMouseLook) return;
        transform.Rotate(0f, Mathf.Clamp(horizontal, -100f, 100f) * 0.16f, 0f);
        pitch = Mathf.Clamp(pitch + Mathf.Clamp(vertical, -100f, 100f) * 0.16f, -80f, 80f);
        viewCamera.transform.localRotation = Quaternion.Euler(pitch, 0f, 0f);
    }

    private void Awake()
    {
        controller = GetComponent<CharacterController>();
        if (viewCamera == null) viewCamera = GetComponentInChildren<Camera>();
    }

    private void Update()
    {
        if (viewCamera == null || controller == null) return;
        var direction = Vector3.zero;
        if (keyboardInputEnabled)
        {
            var turn = (Input.GetKey(KeyCode.E) ? 1 : 0) - (Input.GetKey(KeyCode.Q) ? 1 : 0) + virtualMovement.z;
            if (turn != 0) transform.RotateAround(viewCamera.transform.position, Vector3.up, turn * 85f * Time.deltaTime);
            var forward = viewCamera.transform.forward;
            forward.y = 0f;
            forward.Normalize();
            var right = viewCamera.transform.right;
            right.y = 0f;
            right.Normalize();
            if (Input.GetKey(KeyCode.W) || Input.GetKey(KeyCode.UpArrow)) direction += forward;
            if (Input.GetKey(KeyCode.S) || Input.GetKey(KeyCode.DownArrow)) direction -= forward;
            if (Input.GetKey(KeyCode.D) || Input.GetKey(KeyCode.RightArrow)) direction += right;
            if (Input.GetKey(KeyCode.A) || Input.GetKey(KeyCode.LeftArrow)) direction -= right;
            direction += right * virtualMovement.x + forward * virtualMovement.y;
        }
        direction.y = 0f;
        if (direction.sqrMagnitude > 1f) direction.Normalize();
        var speed = keyboardInputEnabled && Input.GetKey(sprintKey) ? sprintSpeed : walkSpeed;
        var motion = direction * speed;
        motion.y = controller.isGrounded ? -1f : -gravity * Time.deltaTime;
        controller.Move(motion * Time.deltaTime);

        if (allowMouseLook && Input.GetMouseButton(1))
        {
            var lookX = Input.GetAxis("Mouse X") * mouseSensitivity;
            var lookY = Input.GetAxis("Mouse Y") * mouseSensitivity;
            transform.Rotate(0f, lookX, 0f);
            pitch = Mathf.Clamp(pitch - lookY, -80f, 80f);
            viewCamera.transform.localRotation = Quaternion.Euler(pitch, 0f, 0f);
        }
    }
}
