package com.javra.hitungrakaat;

import android.Manifest;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.media.Image;
import android.media.ImageReader;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Base64;
import android.util.Range;
import android.util.Size;
import android.view.Surface;

import androidx.annotation.NonNull;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

@CapacitorPlugin(
    name = "KameraAsli",
    permissions = {
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA })
    }
)
public class KameraAsliPlugin extends Plugin {

    private CameraManager manager;
    private CameraDevice cameraDevice;
    private CameraCaptureSession captureSession;
    private CaptureRequest.Builder previewBuilder;
    private ImageReader imageReader;
    private HandlerThread bgThread;
    private Handler bgHandler;

    private String currentCamId;
    private String ultraWideId;
    private String mainBackId;
    private int sensorOrientation = 90;
    private boolean isFront = false;
    private float zoomMin = 1.0f;
    private float zoomMax = 1.0f;
    private float currentZoom = 1.0f;
    private boolean hasTorch = false;
    private boolean torchOn = false;
    private Rect activeArray;
    private long lastFrameMs = 0;

    @PluginMethod
    public void mulai(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "izinCallback");
            return;
        }
        bukaKamera(call);
    }

    @PermissionCallback
    private void izinCallback(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            bukaKamera(call);
        } else {
            call.reject("Izin kamera ditolak.");
        }
    }

    @PluginMethod
    public void setZoom(PluginCall call) {
        float z = call.getFloat("zoom", 1.0f);
        currentZoom = z;

        // Jika HP menaruh lensa 0,6x di cameraId fisik terpisah (zoomMin >= 0.95)
        if (!isFront && ultraWideId != null && mainBackId != null) {
            boolean perluUltra = z < 0.95f;
            String targetId = perluUltra ? ultraWideId : mainBackId;
            if (!targetId.equals(currentCamId)) {
                currentCamId = targetId;
                bukaUlangId(call, targetId);
                return;
            }
        }

        terapkanRequest(z, torchOn);
        JSObject res = new JSObject();
        res.put("zoom", currentZoom);
        call.resolve(res);
    }

    @PluginMethod
    public void setFlash(PluginCall call) {
        boolean on = call.getBoolean("on", false);
        torchOn = on && hasTorch;
        terapkanRequest(currentZoom, torchOn);
        JSObject res = new JSObject();
        res.put("on", torchOn);
        res.put("supported", hasTorch);
        call.resolve(res);
    }

    @PluginMethod
    public void berhenti(PluginCall call) {
        tutupKamera();
        if (call != null) call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        tutupKamera();
        super.handleOnDestroy();
    }

    private void bukaKamera(PluginCall call) {
        tutupKamera();
        String facing = call.getString("facing", "user");
        isFront = "user".equals(facing);

        try {
            manager = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
            if (manager == null) {
                call.reject("CameraManager tidak tersedia.");
                return;
            }
            pilihKamera(isFront);
            if (currentCamId == null) {
                call.reject("Kamera tidak ditemukan.");
                return;
            }
            bukaKameraDenganId(currentCamId, call);
        } catch (Exception e) {
            call.reject("Gagal membuka kamera: " + e.getMessage());
        }
    }

    private void pilihKamera(boolean front) throws CameraAccessException {
        int targetFacing = front ? CameraCharacteristics.LENS_FACING_FRONT : CameraCharacteristics.LENS_FACING_BACK;
        currentCamId = null;
        ultraWideId = null;
        mainBackId = null;
        zoomMin = 1.0f;
        zoomMax = 1.0f;
        hasTorch = false;

        String bestId = null;
        float bestFocal = Float.MAX_VALUE;
        float wideZoomMin = 1.0f;
        float wideZoomMax = 1.0f;

        List<String> backIds = new ArrayList<>();
        for (String id : manager.getCameraIdList()) {
            CameraCharacteristics ch = manager.getCameraCharacteristics(id);
            Integer lf = ch.get(CameraCharacteristics.LENS_FACING);
            if (lf == null || lf != targetFacing) continue;
            if (bestId == null) bestId = id;
            if (!front) backIds.add(id);
        }

        if (front) {
            currentCamId = bestId;
            bacaKemampuan(currentCamId);
            return;
        }

        // Cari kamera belakang utama (biasanya yang punya rentang zoom terluas atau ID pertama)
        for (String id : backIds) {
            CameraCharacteristics ch = manager.getCameraCharacteristics(id);
            float zMin = 1.0f, zMax = 1.0f;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Range<Float> zr = ch.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
                if (zr != null) {
                    zMin = zr.getLower();
                    zMax = zr.getUpper();
                }
            }
            if (zMin < 0.95f && (zMax - zMin) >= (wideZoomMax - wideZoomMin)) {
                bestId = id;
                wideZoomMin = zMin;
                wideZoomMax = zMax;
            }
        }
        mainBackId = bestId;

        // Jika kamera utama belum punya zoom < 1.0, cari lensa ultrawide dari focal length terkecil
        if (wideZoomMin >= 0.95f && backIds.size() >= 2) {
            float mainFocal = focalPertama(mainBackId);
            for (String id : backIds) {
                if (id.equals(mainBackId)) continue;
                float f = focalPertama(id);
                if (f > 0 && mainFocal > 0 && f < mainFocal * 0.78f && f < bestFocal) {
                    bestFocal = f;
                    ultraWideId = id;
                }
            }
        }

        currentCamId = (currentZoom < 0.95f && ultraWideId != null) ? ultraWideId : mainBackId;
        bacaKemampuan(mainBackId);
        if (ultraWideId != null && zoomMin >= 0.95f) {
            float mainF = focalPertama(mainBackId);
            float ultraF = focalPertama(ultraWideId);
            if (mainF > 0 && ultraF > 0) {
                float ratio = Math.round((ultraF / mainF) * 10f) / 10f;
                zoomMin = Math.max(0.4f, Math.min(0.8f, ratio));
            } else {
                zoomMin = 0.6f;
            }
        }
    }

    private float focalPertama(String id) {
        try {
            CameraCharacteristics ch = manager.getCameraCharacteristics(id);
            float[] fl = ch.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
            return (fl != null && fl.length > 0) ? fl[0] : -1f;
        } catch (Exception e) {
            return -1f;
        }
    }

    private void bacaKemampuan(String id) throws CameraAccessException {
        if (id == null) return;
        CameraCharacteristics ch = manager.getCameraCharacteristics(id);
        Integer ori = ch.get(CameraCharacteristics.SENSOR_ORIENTATION);
        sensorOrientation = (ori != null) ? ori : 90;
        activeArray = ch.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE);
        Boolean fl = ch.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
        hasTorch = !isFront && (fl != null && fl);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Range<Float> zr = ch.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE);
            if (zr != null) {
                zoomMin = zr.getLower();
                zoomMax = zr.getUpper();
            }
        }
        if (zoomMax <= 1.01f) {
            Float dz = ch.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM);
            if (dz != null && dz > 1.0f) zoomMax = dz;
        }
    }

    private void bukaUlangId(PluginCall call, String id) {
        try {
            tutupSessionSaja();
            CameraCharacteristics ch = manager.getCameraCharacteristics(id);
            Integer ori = ch.get(CameraCharacteristics.SENSOR_ORIENTATION);
            sensorOrientation = (ori != null) ? ori : 90;
            activeArray = ch.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE);
            bukaKameraDenganId(id, call);
        } catch (Exception e) {
            if (call != null) call.reject("Gagal pindah lensa: " + e.getMessage());
        }
    }

    private void bukaKameraDenganId(String id, final PluginCall call) throws CameraAccessException, SecurityException {
        bgThread = new HandlerThread("KameraAsliBg");
        bgThread.start();
        bgHandler = new Handler(bgThread.getLooper());

        imageReader = ImageReader.newInstance(640, 480, ImageFormat.YUV_420_888, 2);
        imageReader.setOnImageAvailableListener(reader -> {
            Image img = null;
            try {
                img = reader.acquireLatestImage();
                if (img == null) return;
                long now = System.currentTimeMillis();
                if (now - lastFrameMs < 62) return; // ~16 fps
                lastFrameMs = now;
                String b64 = yuvToJpegBase64(img);
                if (b64 != null) {
                    JSObject ev = new JSObject();
                    ev.put("dataUrl", "data:image/jpeg;base64," + b64);
                    notifyListeners("frame", ev);
                }
            } catch (Exception ignored) {
            } finally {
                if (img != null) img.close();
            }
        }, bgHandler);

        manager.openCamera(id, new CameraDevice.StateCallback() {
            @Override
            public void onOpened(@NonNull CameraDevice camera) {
                cameraDevice = camera;
                mulaiSession(call);
            }

            @Override
            public void onDisconnected(@NonNull CameraDevice camera) {
                tutupKamera();
            }

            @Override
            public void onError(@NonNull CameraDevice camera, int error) {
                tutupKamera();
                if (call != null) call.reject("Error kamera: " + error);
            }
        }, bgHandler);
    }

    private void mulaiSession(final PluginCall call) {
        try {
            Surface surf = imageReader.getSurface();
            previewBuilder = cameraDevice.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            previewBuilder.addTarget(surf);
            previewBuilder.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE);

            cameraDevice.createCaptureSession(Collections.singletonList(surf), new CameraCaptureSession.StateCallback() {
                @Override
                public void onConfigured(@NonNull CameraCaptureSession session) {
                    captureSession = session;
                    terapkanRequest(currentZoom, torchOn);
                    if (call != null) {
                        JSObject res = new JSObject();
                        res.put("zoomMin", zoomMin);
                        res.put("zoomMax", zoomMax);
                        res.put("hasTorch", hasTorch);
                        res.put("hasUltraWide", ultraWideId != null || zoomMin < 0.95f);
                        call.resolve(res);
                    }
                }

                @Override
                public void onConfigureFailed(@NonNull CameraCaptureSession session) {
                    if (call != null) call.reject("Gagal konfigurasi session kamera.");
                }
            }, bgHandler);
        } catch (Exception e) {
            if (call != null) call.reject("Gagal mulai session: " + e.getMessage());
        }
    }

    private void terapkanRequest(float z, boolean flash) {
        if (captureSession == null || previewBuilder == null) return;
        try {
            previewBuilder.set(CaptureRequest.FLASH_MODE,
                (flash && hasTorch) ? CaptureRequest.FLASH_MODE_TORCH : CaptureRequest.FLASH_MODE_OFF);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && currentCamId != null && !currentCamId.equals(ultraWideId)) {
                float clamped = Math.max(zoomMin, Math.min(zoomMax, z));
                previewBuilder.set(CaptureRequest.CONTROL_ZOOM_RATIO, clamped);
            } else if (z >= 1.0f && activeArray != null) {
                float clamped = Math.max(1.0f, Math.min(zoomMax, z));
                int w = activeArray.width();
                int h = activeArray.height();
                int cw = (int) (w / clamped);
                int ch = (int) (h / clamped);
                int left = (w - cw) / 2;
                int top = (h - ch) / 2;
                previewBuilder.set(CaptureRequest.SCALER_CROP_REGION, new Rect(left, top, left + cw, top + ch));
            }
            captureSession.setRepeatingRequest(previewBuilder.build(), null, bgHandler);
        } catch (Exception ignored) {
        }
    }

    private String yuvToJpegBase64(Image image) {
        Image.Plane[] planes = image.getPlanes();
        if (planes.length < 3) return null;
        int w = image.getWidth();
        int h = image.getHeight();
        ByteBuffer yBuf = planes[0].getBuffer();
        ByteBuffer uBuf = planes[1].getBuffer();
        ByteBuffer vBuf = planes[2].getBuffer();
        int ySize = yBuf.remaining();
        int uSize = uBuf.remaining();
        int vSize = vBuf.remaining();
        byte[] nv21 = new byte[ySize + uSize + vSize];
        yBuf.get(nv21, 0, ySize);
        vBuf.get(nv21, ySize, vSize);
        uBuf.get(nv21, ySize + vSize, uSize);

        YuvImage yuv = new YuvImage(nv21, ImageFormat.NV21, w, h, null);
        ByteArrayOutputStream rawJpg = new ByteArrayOutputStream();
        yuv.compressToJpeg(new Rect(0, 0, w, h), 75, rawJpg);
        byte[] bytes = rawJpg.toByteArray();

        int rot = isFront ? ((sensorOrientation + 180) % 360) : sensorOrientation;
        if (rot == 0 && !isFront) {
            return Base64.encodeToString(bytes, Base64.NO_WRAP);
        }
        Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        if (bmp == null) return null;
        Matrix m = new Matrix();
        if (rot != 0) m.postRotate(rot);
        if (isFront) m.postScale(-1f, 1f);
        Bitmap out = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        bmp.recycle();

        ByteArrayOutputStream finalJpg = new ByteArrayOutputStream();
        out.compress(Bitmap.CompressFormat.JPEG, 72, finalJpg);
        out.recycle();
        return Base64.encodeToString(finalJpg.toByteArray(), Base64.NO_WRAP);
    }

    private void tutupSessionSaja() {
        try { if (captureSession != null) captureSession.close(); } catch (Exception ignored) {}
        captureSession = null;
        try { if (cameraDevice != null) cameraDevice.close(); } catch (Exception ignored) {}
        cameraDevice = null;
        try { if (imageReader != null) imageReader.close(); } catch (Exception ignored) {}
        imageReader = null;
        if (bgThread != null) {
            bgThread.quitSafely();
            bgThread = null;
            bgHandler = null;
        }
    }

    private void tutupKamera() {
        torchOn = false;
        tutupSessionSaja();
    }
}
