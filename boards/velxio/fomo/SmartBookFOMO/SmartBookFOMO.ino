#include <Arduino.h>
#include <Person_detection_FOMO_inferencing.h>
#include "esp_camera.h"
#include <cstring>

// SmartBook API room ID; edit if your demo uses another room.
static const char *ROOM_ID = "N.0.56";
static constexpr float MIN_SCORE = 0.50f;
static constexpr unsigned W = EI_CLASSIFIER_INPUT_WIDTH;
static constexpr unsigned H = EI_CLASSIFIER_INPUT_HEIGHT;
static uint32_t pixels[W * H];
static bool camera_ready = false;
static_assert(W == 64 && H == 64, "Expected the supplied 64x64 FOMO model");

static bool start_camera() {
    camera_config_t c{};
    c.pin_pwdn = c.pin_reset = -1;
    c.pin_xclk = 10;
    c.pin_sccb_sda = 40; c.pin_sccb_scl = 39;
    c.pin_d0 = 15; c.pin_d1 = 17; c.pin_d2 = 18; c.pin_d3 = 16;
    c.pin_d4 = 14; c.pin_d5 = 12; c.pin_d6 = 11; c.pin_d7 = 48;
    c.pin_vsync = 38; c.pin_href = 47; c.pin_pclk = 13;
    c.xclk_freq_hz = 20000000;
    c.ledc_timer = LEDC_TIMER_0; c.ledc_channel = LEDC_CHANNEL_0;
    c.pixel_format = PIXFORMAT_RGB565;
    c.frame_size = FRAMESIZE_QVGA;
    c.fb_count = 1;
    c.fb_location = CAMERA_FB_IN_PSRAM;
    c.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
    esp_err_t err = esp_camera_init(&c);
    Serial.printf("Camera init: 0x%x\n", (unsigned)err);
    return err == ESP_OK;
}

static bool capture() {
    camera_fb_t *fb = esp_camera_fb_get();
    if (!fb) { Serial.println("Camera capture failed"); return false; }
    const unsigned sw = fb->width, sh = fb->height;
    if (!sw || !sh || fb->format != PIXFORMAT_RGB565 ||
        fb->len < (size_t)sw * sh * 2) {
        esp_camera_fb_return(fb);
        Serial.println("Unexpected camera format");
        return false;
    }
    // Fit the longest dimension, preserving aspect ratio, with black padding.
    unsigned dw, dh;
    if (sw * H >= sh * W) { dw = W; dh = sh * W / sw; }
    else { dh = H; dw = sw * H / sh; }
    if (!dw || !dh) { esp_camera_fb_return(fb); return false; }
    const unsigned left = (W - dw) / 2, top = (H - dh) / 2;
    memset(pixels, 0, sizeof(pixels));
    for (unsigned y = 0; y < dh; ++y) {
        const unsigned sy = (2 * y + 1) * sh / (2 * dh);
        for (unsigned x = 0; x < dw; ++x) {
            const unsigned sx = (2 * x + 1) * sw / (2 * dw);
            const size_t i = 2 * ((size_t)sy * sw + sx);
            const uint16_t p = (uint16_t(fb->buf[i]) << 8) | fb->buf[i + 1];
            const uint32_t r = ((p >> 11) & 31) * 255 / 31;
            const uint32_t g = ((p >> 5) & 63) * 255 / 63;
            const uint32_t b = (p & 31) * 255 / 31;
            pixels[(top + y) * W + left + x] = (r << 16) | (g << 8) | b;
        }
    }
    esp_camera_fb_return(fb);
    return true;
}

static int get_pixels(size_t offset, size_t length, float *out) {
    if (offset > W * H || length > W * H - offset) return -1;
    for (size_t i = 0; i < length; ++i) out[i] = float(pixels[offset + i]);
    return 0;
}

void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.println("SmartBook FOMO boot: 64x64 RGB INT8 / hum");
    Serial.printf("Free heap: %u; PSRAM: %u\n", (unsigned)ESP.getFreeHeap(), (unsigned)ESP.getPsramSize());
    camera_ready = start_camera();
}

void loop() {
    if (!camera_ready) { delay(2000); return; }
    if (!capture()) { delay(250); return; }
    ei::signal_t signal{};
    signal.total_length = W * H;
    signal.get_data = get_pixels;
    ei_impulse_result_t result{};
    Serial.println("Inference start");
    unsigned long started = millis();
    EI_IMPULSE_ERROR err = run_classifier(&signal, &result, false);
    if (err != EI_IMPULSE_OK) {
        Serial.printf("Inference failed: %d\n", (int)err);
        delay(250); return;  // Do not publish an empty-room signal on failure.
    }
    unsigned people = 0;
    for (uint32_t i = 0; i < result.bounding_boxes_count; ++i) {
        const auto &box = result.bounding_boxes[i];
        if (box.value < MIN_SCORE || !box.label || strcmp(box.label, "hum") != 0) continue;
        ++people;
        Serial.printf("hum %.3f at x=%u y=%u w=%u h=%u\n", box.value,
                      (unsigned)box.x, (unsigned)box.y,
                      (unsigned)box.width, (unsigned)box.height);
    }
    Serial.printf("People: %u | inference wall time: %lu ms\n", people, millis() - started);
    // No items or noise fields: they were not measured, rather than absent.
    Serial.printf("SMARTBOOK_VELXIO {\"kind\":\"observation\",\"roomId\":\"%s\",\"peopleCount\":%u}\n", ROOM_ID, people);
    delay(250);
}
