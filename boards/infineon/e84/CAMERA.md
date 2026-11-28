# E84 camera with the existing operator relay

The operator can keep watching the board display and pressing Space in
`boards/infineon/presence_control.py` from origin/main (commit f675da3). That script
continues to send to /api/occupancy. No firmware patch is needed for manual
relay. To see or automatically forward frame counts, use the optional build below.

## First time in the Live Lab

There are three places to keep straight. **SmartBook** is the web app you open in a browser. **ModusToolbox** builds the C program that runs on the E84. **KitProg3** is the interface used to load that program and read its printed messages. The E84 camera supplies the pictures. SmartBook receives observations such as a people count.

### Start with Diana's working setup

1. Sign in to the [E84 Live Lab](https://infineon-live-lab.tenxerlabs.com/app/psoc-edge-e84) during your team's slot. Check with Diana which room ID and SmartBook instance she is using.
2. If her vision demo is running, watch the board display first. A box around a person is evidence that the camera and model are working. Programming the board replaces the running application, so keep that demo running if you're testing her relay.
3. With her operator relay running, press Space once when the observed room changes between empty and occupied. Look for HTTP 202 in the relay output, then check the same room in SmartBook. The operator supplies this transition manually. For automatic frame counts, continue below.

### Build the automatic camera output

1. Prepare a separate copy of the Infineon vision application at the revision linked below. Use ModusToolbox Project Creator with the E84 evaluation kit target and the AI Hub Deploy Vision example. Check that the application folder contains a top-level Makefile, proj_cm55 and ml_pipeline_eur_libs. Run the patch commands in **this folder**. The SmartBook repository supplies the patch. [Infineon's project creation and IDE instructions](https://github.com/Infineon/mtb-example-psoc-edge-ml-aihub-deploy-vision/blob/f71f081cc372a068d35e680a89ab5bc67dda0f69/docs/using_the_code_example.md)
2. Follow the file-copy and patch checklist below. A successful git apply --check normally prints nothing. If it reports a mismatch, check the example revision before continuing.
3. In ModusToolbox, build the **whole application**. Build translates the project into firmware files. Check the build log for success before selecting Program for the E84 target. Program writes those files to the board. The application starts automatically afterward.
4. In the lab's serial terminal, select the KitProg3 port assigned to the board. Set 115200 baud, 8 data bits, no parity and 1 stop bit. Look for the startup line **PSOC Edge MCU: AI Hub deploy vision**, then the SMARTBOOK_CAMERA lines shown below. A startup line alone verifies only that the firmware started.
5. Compare two scenes, one clear and one with a visible person, if the lab allows you to change the camera view. First verify that the board output changes. Then enable the automatic bridge and verify that SmartBook changes for the same room. If the board count changes but the web page does not, check the relay's HTTP response, target URL, room ID and the app's OCCUPANCY_SOURCE=board setting.

### Which SmartBook files do what?

| File | Role |
|---|---|
| boards/infineon/presence_control.py | Diana's manual relay on origin/main. Sends the operator's Space-key changes to the app. |
| boards/infineon/camera_observation.h | Formats a camera result as a short line of text for the board's serial output. |
| boards/infineon/e84/tinyyolo-camera.patch | Updates the vendor vision project to count detected people and call that header for each valid frame. |
| boards/infineon/bridge.py | Optional Python reader. With --camera it reads those lines from serial or a terminal log and sends stable observations to /api/occupancy. |
| app/api/occupancy/route.ts | Receives the manual relay and serial bridge events. |
| boards/infineon/e84/https-probe.patch, smartbook_client.h, smartbook_config.example.h | Separate Wi-Fi test and C networking helpers. The config template supplies the hostname, room ID and key for that test. |
| app/api/board/route.ts and boards/infineon/e84/README.md | Direct Wi-Fi receiver and its setup guide. HTTP 200 is the connection probe. HTTP 202 means the app accepted an observation. |

### Firmware files and commands

1. Import the [AI Hub Deploy Vision example at f71f081](https://github.com/Infineon/mtb-example-psoc-edge-ml-aihub-deploy-vision/tree/f71f081cc372a068d35e680a89ab5bc67dda0f69)
   into a separate ModusToolbox application for KIT_PSE84_EVAL_EPC2.
2. Copy the two headers and archive from the [pinned TinyYOLOv2 fw directory](https://github.com/Infineon/deepcraft-model-zoo-for-psoc/tree/f1386c3fc3a5587c74a80951b73aeca7438cba97/TinyYolov2/fw)
   into the application's ml_pipeline_eur_libs directory, replacing pipeline.h.
   The expected SHA-256 of TINY_YOLO_V2_OBJECT_DETECTION_pipeline.a is
   e11e714001a0f2b325e38214330e42004a7fd0304130ed73c77d0d812674359d.
3. Copy SmartBook's boards/infineon/camera_observation.h into proj_cm55/source.
   From the application root run `git apply --check /path/to/tinyyolo-camera.patch`
   then `git apply /path/to/tinyyolo-camera.patch`. Build the entire application
   and program the kit following Infineon's example. The patch selects the model,
   counts the retained person boxes for each frame, preserves LCD drawing, and
   emits a UART line after successful inference and postprocessing.
4. Verify live empty and occupied scenes. Expect `SMARTBOOK_CAMERA 0 unknown`
   or `SMARTBOOK_CAMERA 1 unknown` alongside the normal LCD output. Unknown
   refers to belongings. These weights detect people. A failed inference,
   disconnected camera, or static-image build should not produce a fresh reading.
5. Optional automatic publishing: run the existing `python bridge.py --camera`
   with the same URL, key, and room as the operator. If Tera Term owns the serial
   port, use `--logfile PATH` to follow its log. A stable change is forwarded
   after three camera readings. Choose a single publisher per room. Leaving the
   display or a UART monitor open alongside the operator relay is fine.

The separate Wi-Fi probe tests connectivity to /api/board. It is a different
firmware image; flashing it replaces the vision application on that kit.
Serial camera output can also coexist with networking in a combined firmware,
but the probe does not forward detections from this image. This camera build
requires neither Wi-Fi nor a change to the operator's transport.
