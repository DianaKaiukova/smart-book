#ifndef SMARTBOOK_CLIENT_H
#define SMARTBOOK_CLIENT_H
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include "cy_http_client_api.h"
#include "smartbook_config.h"

/* Invoke on the network task, after TLS connect. Never queue or replay old frames. */
static inline bool smartbook_post(cy_http_client_t client, const char *body, unsigned expected)
{
    static uint8_t buffer[2048];
    cy_http_client_request_header_t request = {0};
    cy_http_client_response_t response = {0};
    cy_http_client_header_t headers[] = {
        { .field = "Content-Type", .field_len = sizeof("Content-Type") - 1,
          .value = "application/json", .value_len = sizeof("application/json") - 1 },
        { .field = "x-occupancy-key", .field_len = sizeof("x-occupancy-key") - 1,
          .value = SMARTBOOK_KEY, .value_len = sizeof(SMARTBOOK_KEY) - 1 }
    };
    request.buffer = buffer;
    request.buffer_len = sizeof(buffer);
    request.method = CY_HTTP_CLIENT_METHOD_POST;
    request.resource_path = "/api/board";
    request.range_end = -1;
    cy_rslt_t rc = cy_http_client_write_header(client, &request, headers, 2);
    if (rc == CY_RSLT_SUCCESS)
        rc = cy_http_client_send(client, &request, (uint8_t *)body, strlen(body), &response);
    if (rc != CY_RSLT_SUCCESS) {
        printf("SmartBook transport error %lu\r\n", (unsigned long)rc);
        return false;
    }
    printf("SmartBook HTTP %u: %.*s\r\n", (unsigned)response.status_code,
           (int)response.body_len, response.body ? (const char *)response.body : "");
    return response.status_code == expected;
}

static inline bool smartbook_probe(cy_http_client_t client)
{
    return smartbook_post(client, "{\"kind\":\"probe\",\"roomId\":\"" SMARTBOOK_ROOM "\"}", 200);
}

/* Omit items with person-only weights. The caller supplies a fresh count. */
static inline bool smartbook_people(cy_http_client_t client, unsigned people)
{
    if (people > 500) return false;
    char body[160];
    int n = snprintf(body, sizeof(body),
        "{\"kind\":\"observation\",\"roomId\":\"%s\",\"peopleCount\":%u}",
        SMARTBOOK_ROOM, people);
    return n > 0 && (size_t)n < sizeof(body) && smartbook_post(client, body, 202);
}
#endif
