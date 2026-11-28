#ifndef SMARTBOOK_CAMERA_OBSERVATION_H
#define SMARTBOOK_CAMERA_OBSERVATION_H

#include <stdbool.h>
#include <stdio.h>

/* Call once per successfully processed frame, after filtering detections.
 * With person-only weights pass items_evaluated=false. UART uses retargeted printf. */
static inline void smartbook_camera_observation(unsigned people, bool items_evaluated,
                                               bool items_visible)
{
    const char *items = items_evaluated ? (items_visible ? "yes" : "no") : "unknown";
    printf("SMARTBOOK_CAMERA %u %s\r\n", people, items);
}

#endif
