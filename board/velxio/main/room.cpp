#include <cmath>
#include <cstdio>
#include "driver/i2s_pdm.h"
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include "coco_detect.hpp"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

static i2s_chan_handle_t microphone;

static void start_sensors() {
    camera_config_t c{};
    c.pin_pwdn = c.pin_reset = -1;
    c.pin_xclk = 10; c.pin_sccb_sda = 40; c.pin_sccb_scl = 39;
    c.pin_d0 = 15; c.pin_d1 = 17; c.pin_d2 = 18; c.pin_d3 = 16;
    c.pin_d4 = 14; c.pin_d5 = 12; c.pin_d6 = 11; c.pin_d7 = 48;
    c.pin_vsync = 38; c.pin_href = 47; c.pin_pclk = 13;
    c.xclk_freq_hz = 20000000;
    c.ledc_timer = LEDC_TIMER_0; c.ledc_channel = LEDC_CHANNEL_0;
    c.pixel_format = PIXFORMAT_RGB565; c.frame_size = FRAMESIZE_QVGA;
    c.fb_count = 1; c.fb_location = CAMERA_FB_IN_PSRAM;
    ESP_ERROR_CHECK(esp_camera_init(&c));

    i2s_chan_config_t channel = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    ESP_ERROR_CHECK(i2s_new_channel(&channel, nullptr, &microphone));
    i2s_pdm_rx_config_t pdm{};
    pdm.clk_cfg = I2S_PDM_RX_CLK_DEFAULT_CONFIG(16000);
    pdm.slot_cfg = I2S_PDM_RX_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO);
    pdm.gpio_cfg.clk = GPIO_NUM_42; pdm.gpio_cfg.din = GPIO_NUM_41;
    ESP_ERROR_CHECK(i2s_channel_init_pdm_rx_mode(microphone, &pdm));
}

static bool read_level(double &dbfs) {
    int16_t samples[1024];
    size_t bytes = 0;
    ESP_ERROR_CHECK(i2s_channel_enable(microphone));
    auto result = i2s_channel_read(microphone, samples, sizeof(samples), &bytes, 500);
    ESP_ERROR_CHECK(i2s_channel_disable(microphone));
    if (result != ESP_OK || bytes != sizeof(samples)) return false;
    double sum = 0, squares = 0;
    for (double sample : samples) { sum += sample; squares += sample * sample; }
    double mean = sum / 1024;
    double power = fmax(0, squares / 1024 - mean * mean);
    dbfs = 10 * log10(fmax(1e-12, power / (32768.0 * 32768.0)));
    return true;
}

extern "C" void app_main() {
    start_sensors();
    static COCODetect detector(COCODetect::YOLO11N_320_S8_V1);
    static const struct { int id; const char *name; } items[] = {
        {24,"backpack"}, {25,"umbrella"}, {26,"handbag"}, {28,"suitcase"}, {39,"bottle"}, {63,"laptop"}
    };
    auto rgb = static_cast<uint8_t *>(heap_caps_malloc(320 * 240 * 3, MALLOC_CAP_SPIRAM));
    if (!rgb) { puts("Insufficient PSRAM for camera input"); return; }
    for (;;) {
        auto frame = esp_camera_fb_get();
        if (!frame) { vTaskDelay(pdMS_TO_TICKS(250)); continue; }
        bool valid = frame->format == PIXFORMAT_RGB565 && frame->width == 320 &&
                     frame->height == 240 && frame->len == 320 * 240 * 2;
        if (valid) {
            for (int i = 0; i < 320 * 240; ++i) {
                unsigned pixel = (frame->buf[2*i] << 8) | frame->buf[2*i+1];
                rgb[3*i] = ((pixel >> 11) * 255) / 31;
                rgb[3*i+1] = (((pixel >> 5) & 63) * 255) / 63;
                rgb[3*i+2] = ((pixel & 31) * 255) / 31;
            }
        }
        esp_camera_fb_return(frame);
        if (!valid) { puts("Unexpected camera frame format"); vTaskDelay(pdMS_TO_TICKS(250)); continue; }
        dl::image::img_t image{};
        image.data = rgb; image.width = 320; image.height = 240; image.pix_type = dl::image::DL_IMAGE_PIX_TYPE_RGB888;
        unsigned people = 0;
        bool seen[6]{};
        for (const auto &d : detector.run(image)) {
            if (d.score < 0.5f) continue;
            if (d.category == 0) ++people;
            for (int i = 0; i < 6; ++i) if (d.category == items[i].id) seen[i] = true;
        }
        double level;
        bool has_level = read_level(level);
        printf("SMARTBOOK_VELXIO {\"kind\":\"observation\",\"roomId\":\"N.0.56\",\"peopleCount\":%u,\"items\":[", people);
        bool first = true;
        for (int i = 0; i < 6; ++i) if (seen[i]) {
            printf("%s\"%s\"", first ? "" : ",", items[i].name); first = false;
        }
        printf("]");
        if (has_level) printf(",\"noiseDbfs\":%.1f", level);
        puts("}");
        vTaskDelay(pdMS_TO_TICKS(250));
    }
}
