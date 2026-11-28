# E84 camera with the existing operator relay

The operator can keep watching the board display and pressing Space in
`board/presence_control.py` from origin/main (commit f675da3). That script
continues to send to /api/occupancy. No firmware patch is needed for manual
relay. To see or automatically forward frame counts, use the optional build below.

1. Import the [AI Hub Deploy Vision example at f71f081](https://github.com/Infineon/mtb-example-psoc-edge-ml-aihub-deploy-vision/tree/f71f081cc372a068d35e680a89ab5bc67dda0f69)
   into a separate ModusToolbox application for KIT_PSE84_EVAL_EPC2.
2. Copy the two headers and archive from the [pinned TinyYOLOv2 fw directory](https://github.com/Infineon/deepcraft-model-zoo-for-psoc/tree/f1386c3fc3a5587c74a80951b73aeca7438cba97/TinyYolov2/fw)
   into the application's ml_pipeline_eur_libs directory, replacing pipeline.h.
   The expected SHA-256 of TINY_YOLO_V2_OBJECT_DETECTION_pipeline.a is
   e11e714001a0f2b325e38214330e42004a7fd0304130ed73c77d0d812674359d.
3. Copy SmartBook's board/camera_observation.h into proj_cm55/source.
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
