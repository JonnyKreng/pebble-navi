#pragma once

#include <pebble.h>

void navigation_init(void);
int navigation_get_chunk_size(void);
Layer* navigation_create_map_layer(GRect bounds);
void navigation_destroy_map_layer(void);
void navigation_set_touch_enabled(bool enabled);
bool navigation_handle_message(DictionaryIterator* iter);
