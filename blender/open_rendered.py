# DMC Office: mở file là vào thẳng chế độ Rendered (Cycles) qua góc camera, giống ảnh render.
# Blender chỉ chạy script này sau khi bạn bấm "Allow Execution" lúc mở file (hoặc khi đã bật
# Auto Run Python Scripts). Bấm "Continue Safely" thì file vẫn mở ở Material Preview; bấm Z > Rendered.
# Script không ghi file, không dùng mạng, chỉ làm 2 việc:
#  1. Nếu Cycles chưa được chọn GPU (Preferences > System > Cycles Render Devices = None) và máy có
#     GPU dùng được, chọn GPU đó. Blender chỉ lưu thay đổi này nếu Preferences được lưu.
#     Không có GPU thì Cycles tự chạy bằng CPU: cùng chất lượng, chỉ chậm hơn.
#  2. Chuyển khung 3D lớn nhất sang Rendered, nhìn qua camera (một khung thôi, cho nhẹ máy).
# Muốn tắt: Text Editor > menu Text > bỏ dấu "Register" > lưu file.
import bpy

_GPU_KINDS = ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI')    # NVIDIA, NVIDIA, AMD, Apple, Intel


def _use_gpu():
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        if prefs.get_compute_device_type() == 'NONE':
            # Chỉ dò khi chưa chọn loại nào, dừng ở loại đầu tiên có GPU đang bật và driver đủ mới
            # (Cycles cảnh báo việc dò thiết bị có thể làm vài driver bị crash, nên dò càng ít càng tốt).
            for kind in _GPU_KINDS:
                if any(d.type == kind and d.use and getattr(d, 'meets_driver_requirement', True)
                       for d in prefs.get_devices_for_type(kind)):
                    prefs.compute_device_type = kind
                    break
        return prefs.has_active_device()
    except Exception as e:                                  # Cycles bị tắt, bản Blender khác...
        print('DMC: GPU check skipped:', e)
        return False


def _rendered():
    try:
        views = [(a, w) for w in bpy.context.window_manager.windows if w.screen
                 for a in w.screen.areas if a.type == 'VIEW_3D']
        # Đã có khung Rendered thì thôi (tránh chạy 2 phiên Cycles cùng lúc).
        if views and not any(a.spaces.active.shading.type == 'RENDERED' for a, _ in views):
            area, win = max(views, key=lambda v: v[0].width * v[0].height)
            sp = area.spaces.active
            sp.shading.type = 'RENDERED'
            if sp.region_3d and win.scene.camera:
                sp.region_3d.view_perspective = 'CAMERA'
    except Exception as e:
        print('DMC: could not switch the 3D view:', e)
    return None                                             # timer chỉ chạy một lần


_gpu = _use_gpu()
print('DMC: Cycles device:', 'GPU' if _gpu else 'CPU (no usable GPU found)')
_rendered()
bpy.app.timers.register(_rendered, first_interval=0.5)     # chắc ăn: kiểm tra lại khi giao diện đã sẵn sàng
