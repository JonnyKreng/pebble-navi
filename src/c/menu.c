#include <pebble.h>
#include "menu.h"
#include "dictation.h"

#define MAX_DEST_NAMES 30
#define MAX_NAME_LEN 32
#define ITEM_HEIGHT 36

static MenuMode s_mode = MODE_MAP;
static Layer* s_menu_layer;
static MenuSendCallback s_send_cb;
static bool s_has_route;
static bool s_has_pan_offset;
static bool s_backlight_on;
static char s_backlight_label[20];
static RouteMode s_route_mode;
static char s_route_label[20];
static bool s_rotation_mode;
static char s_rotation_label[20];
#ifdef PBL_BW
static int s_brightness = 40;
#else
static int s_brightness = 50;
#endif
static char s_brightness_label[20];

static int s_selected_index;
static char s_menu_status[32];

static char s_dest_names[MAX_DEST_NAMES][MAX_NAME_LEN];
static int s_dest_names_total;
static int s_dest_names_received;
static bool s_collecting_dests;
static int s_dest_scroll_offset;
static bool s_show_dictation;

static void update_backlight_label(void)
{
    snprintf(s_backlight_label, sizeof(s_backlight_label),
             s_backlight_on ? "Backlight: On" : "Backlight: Off");
}

static void update_route_label(void)
{
    static const char* names[] = {
        [ROUTE_MODE_WALKING] = "Walking",
        [ROUTE_MODE_CYCLING] = "Cycling",
        [ROUTE_MODE_DRIVING] = "Driving",
    };
    snprintf(s_route_label, sizeof(s_route_label),
             "Mode: %s", names[s_route_mode]);
}

static void update_rotation_label(void)
{
    snprintf(s_rotation_label, sizeof(s_rotation_label),
             "Rotate Map: %s", s_rotation_mode ? "On" : "Off");
}

static void update_brightness_label(void)
{
    snprintf(s_brightness_label, sizeof(s_brightness_label),
             "Brightness: %d", s_brightness);
}

static void draw_about(GContext* ctx, GRect bounds)
{
    graphics_context_set_fill_color(ctx, GColorBlack);
    graphics_fill_rect(ctx, bounds, 0, GCornerNone);
    graphics_context_set_text_color(ctx, GColorWhite);

    const char* lines[] = {
        "Map data:",
        "(c) OpenStreetMap",
        "contributors (ODbL)",
        "",
        "Full attributions",
        "in phone settings",
    };
    int num_lines = sizeof(lines) / sizeof(lines[0]);
    int line_h = 18;
    int total_h = num_lines * line_h;
    int y = bounds.origin.y + (bounds.size.h - total_h) / 2;

    for (int i = 0; i < num_lines; i++)
    {
        GRect r = GRect(0, y, bounds.size.w, line_h);
        graphics_draw_text(ctx, lines[i],
                           fonts_get_system_font(FONT_KEY_GOTHIC_18),
                           r, GTextOverflowModeTrailingEllipsis,
                           GTextAlignmentCenter, NULL);
        y += line_h;
    }
}

static int get_main_menu_count(void)
{
    int count = 7;
    if (s_has_route) count++;
    if (s_has_pan_offset) count++;
    return count;
}

static int main_menu_index_to_slot(int index)
{
    int visible = 0;
    for (int slot = 0; slot < 9; slot++)
    {
        if (slot == 1 && !s_has_route) continue;
        if (slot == 2 && !s_has_pan_offset) continue;
        if (visible == index) return slot;
        visible++;
    }
    return 8;
}

static void menu_layer_update_proc(Layer* layer, GContext* ctx)
{
    GRect bounds = layer_get_bounds(layer);

    if (s_mode == MODE_BRIGHTNESS)
    {
        update_brightness_label();
        GRect banner = GRect(0, 0, bounds.size.w, 26);
        graphics_context_set_fill_color(ctx, GColorBlack);
        graphics_fill_rect(ctx, banner, 0, GCornerNone);
        graphics_context_set_text_color(ctx, GColorWhite);
        graphics_draw_text(ctx, s_brightness_label,
                           fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD),
                           banner, GTextOverflowModeTrailingEllipsis,
                           GTextAlignmentCenter, NULL);
        return;
    }

    graphics_context_set_fill_color(ctx, GColorBlack);
    graphics_fill_rect(ctx, bounds, 0, GCornerNone);

    if (s_mode == MODE_ABOUT)
    {
        draw_about(ctx, bounds);
        return;
    }

    if (s_mode == MODE_DICTATE_WAITING)
    {
        graphics_context_set_text_color(ctx, GColorWhite);
        GRect r = GRect(0, (bounds.size.h - 24) / 2, bounds.size.w, 24);
        graphics_draw_text(ctx, dictation_get_status_text(),
                           fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                           r, GTextOverflowModeTrailingEllipsis,
                           GTextAlignmentCenter, NULL);
        return;
    }

    if (s_mode == MODE_STATUS)
    {
        graphics_context_set_text_color(ctx, GColorWhite);
        GRect r = GRect(0, (bounds.size.h - 24) / 2, bounds.size.w, 24);
        graphics_draw_text(ctx, s_menu_status,
                           fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                           r, GTextOverflowModeTrailingEllipsis,
                           GTextAlignmentCenter, NULL);
        return;
    }

    if (s_mode == MODE_MAIN_MENU)
    {
#if defined(PBL_ROUND)
        int center_y = bounds.size.h / 2 - ITEM_HEIGHT / 2;
#else
        int num_visible = get_main_menu_count();
        int item_h = ITEM_HEIGHT;
        if (num_visible * item_h > bounds.size.h)
        {
            item_h = bounds.size.h / num_visible;
        }
        int start_y = (bounds.size.h - num_visible * item_h) / 2;
#endif

        int drawn = 0;
        for (int slot = 0; slot < 9; slot++)
        {
            if (slot == 1 && !s_has_route) continue;
            if (slot == 2 && !s_has_pan_offset) continue;

            const char* text;
            switch (slot)
            {
                case 0: text = "Select Destination"; break;
                case 1: text = "Stop Routing";       break;
                case 2: text = "Re-center";          break;
                case 3: text = "Save Location";      break;
                case 4: text = s_route_label;        break;
                case 5: text = s_backlight_label;    break;
                case 6: text = s_rotation_label;     break;
                case 7: text = "Brightness";         break;
                default: text = "About";             break;
            }

#if defined(PBL_ROUND)
            int item_y = center_y + (drawn - s_selected_index) * ITEM_HEIGHT;
            if (item_y + ITEM_HEIGHT <= 0 || item_y >= bounds.size.h)
            { drawn++; continue; }
#else
            int item_y = start_y + drawn * item_h;
#endif

#if defined(PBL_ROUND)
            GRect item_rect = GRect(0, item_y, bounds.size.w, ITEM_HEIGHT);
#else
            GRect item_rect = GRect(0, item_y, bounds.size.w, item_h);
#endif

            if (drawn == s_selected_index)
            {
                graphics_context_set_fill_color(ctx, GColorWhite);
                graphics_fill_rect(ctx, item_rect, 0, GCornerNone);
                graphics_context_set_text_color(ctx, GColorBlack);
            }
            else
            {
                graphics_context_set_text_color(ctx, GColorWhite);
            }

            graphics_draw_text(ctx, text,
                               fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                               item_rect, GTextOverflowModeTrailingEllipsis,
                               GTextAlignmentCenter, NULL);
            drawn++;
        }
    }
    else if (s_mode == MODE_DEST_LIST)
    {
        bool show_dictate = s_show_dictation;
        int dict_offset = show_dictate ? 1 : 0;
        int total_items = s_dest_names_total + dict_offset;
#if defined(PBL_ROUND)
        int center_y = bounds.size.h / 2 - ITEM_HEIGHT / 2;
#else
        int max_visible = bounds.size.h / ITEM_HEIGHT;
        if (s_selected_index < s_dest_scroll_offset)
        {
            s_dest_scroll_offset = s_selected_index;
        }
        else if (s_selected_index >= s_dest_scroll_offset + max_visible)
        {
            s_dest_scroll_offset = s_selected_index - max_visible + 1;
        }
#endif

        for (int slot = 0; slot < total_items; slot++)
        {
#if defined(PBL_ROUND)
            int item_y = center_y + (slot - s_selected_index) * ITEM_HEIGHT;
            if (item_y + ITEM_HEIGHT <= 0 || item_y >= bounds.size.h) continue;
#else
            int drawn = slot - s_dest_scroll_offset;
            if (drawn < 0 || drawn >= max_visible) continue;
            int item_y = drawn * ITEM_HEIGHT;
#endif

            GRect item_rect = GRect(0, item_y, bounds.size.w, ITEM_HEIGHT);

            if (slot == s_selected_index)
            {
                graphics_context_set_fill_color(ctx, GColorWhite);
                graphics_fill_rect(ctx, item_rect, 0, GCornerNone);
                graphics_context_set_text_color(ctx, GColorBlack);
            }
            else
            {
                graphics_context_set_text_color(ctx, GColorWhite);
            }

            if (show_dictate && slot == 0)
            {
                graphics_draw_text(ctx, "> Dictate",
                                   fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                                   item_rect, GTextOverflowModeTrailingEllipsis,
                                   GTextAlignmentCenter, NULL);
            }
            else
            {
                graphics_draw_text(ctx, s_dest_names[slot - dict_offset],
                                   fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                                   item_rect, GTextOverflowModeTrailingEllipsis,
                                   GTextAlignmentCenter, NULL);
            }
        }
    }
    else if (s_mode == MODE_DICTATE_LIST)
    {
        int total = dictation_get_total();
#if defined(PBL_ROUND)
        int center_y = bounds.size.h / 2 - ITEM_HEIGHT / 2;
#else
        int max_visible = bounds.size.h / ITEM_HEIGHT;
        if (s_selected_index < s_dest_scroll_offset)
            s_dest_scroll_offset = s_selected_index;
        else if (s_selected_index >= s_dest_scroll_offset + max_visible)
            s_dest_scroll_offset = s_selected_index - max_visible + 1;
#endif

        for (int i = 0; i < total; i++)
        {
#if defined(PBL_ROUND)
            int item_y = center_y + (i - s_selected_index) * ITEM_HEIGHT;
            if (item_y + ITEM_HEIGHT <= 0 || item_y >= bounds.size.h) continue;
#else
            int drawn = i - s_dest_scroll_offset;
            if (drawn < 0 || drawn >= max_visible) continue;
            int item_y = drawn * ITEM_HEIGHT;
#endif

            GRect item_rect = GRect(0, item_y, bounds.size.w, ITEM_HEIGHT);

            if (i == s_selected_index)
            {
                graphics_context_set_fill_color(ctx, GColorWhite);
                graphics_fill_rect(ctx, item_rect, 0, GCornerNone);
                graphics_context_set_text_color(ctx, GColorBlack);
            }
            else
            {
                graphics_context_set_text_color(ctx, GColorWhite);
            }

            char line[100];
            snprintf(line, sizeof(line), "%s (%s)",
                     dictation_get_name(i), dictation_get_dist(i));

            graphics_draw_text(ctx, line,
                               fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                               item_rect, GTextOverflowModeTrailingEllipsis,
                               GTextAlignmentCenter, NULL);
        }
    }
}

static void dictation_event_cb(DictationEvent event, const char* status_text)
{
    switch (event)
    {
        case DictationEventListening:
            s_mode = MODE_DICTATE_WAITING;
            break;
        case DictationEventSearching:
            s_mode = MODE_DICTATE_WAITING;
            break;
        case DictationEventResultsReady:
            s_mode = MODE_DICTATE_LIST;
            s_selected_index = 0;
            s_dest_scroll_offset = 0;
            break;
        case DictationEventFailed:
            if (status_text && status_text[0])
            {
                s_mode = MODE_DICTATE_WAITING;
            }
            else
            {
                s_mode = MODE_DEST_LIST;
                s_selected_index = 0;
            }
            break;
        case DictationEventCancelled:
            s_mode = MODE_DEST_LIST;
            s_selected_index = 0;
            break;
    }
    layer_mark_dirty(s_menu_layer);
}

void menu_init(Layer* parent_layer, MenuSendCallback send_cb)
{
    s_send_cb = send_cb;
    s_mode = MODE_MAP;
    s_selected_index = 0;
    s_has_route = false;
    s_backlight_on = false;
    update_backlight_label();
    s_route_mode = ROUTE_MODE_WALKING;
    update_route_label();
    s_rotation_mode = false;
    update_rotation_label();
    s_collecting_dests = false;
    s_dest_names_total = 0;
    s_dest_names_received = 0;
    s_dest_scroll_offset = 0;
    s_show_dictation = true;

    dictation_init(dictation_event_cb);

    s_menu_layer = layer_create(layer_get_bounds(parent_layer));
    layer_set_update_proc(s_menu_layer, menu_layer_update_proc);
    layer_set_hidden(s_menu_layer, true);
    layer_add_child(parent_layer, s_menu_layer);
}

void menu_destroy(void)
{
    light_enable(false);
    dictation_destroy();
    if (s_menu_layer)
    {
        layer_destroy(s_menu_layer);
        s_menu_layer = NULL;
    }
}

MenuMode menu_get_mode(void)
{
    return s_mode;
}

void menu_show_main(void)
{
    s_mode = MODE_MAIN_MENU;
    s_selected_index = 0;
    s_collecting_dests = false;
    layer_set_hidden(s_menu_layer, false);
    layer_mark_dirty(s_menu_layer);
}

void menu_set_has_route(bool has_route)
{
    s_has_route = has_route;
    if (s_mode == MODE_MAIN_MENU)
    {
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_set_has_pan_offset(bool has_offset)
{
    s_has_pan_offset = has_offset;
    if (s_mode == MODE_MAIN_MENU)
    {
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_set_route_mode(RouteMode mode)
{
    s_route_mode = mode;
    update_route_label();
    if (s_mode == MODE_MAIN_MENU)
    {
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_set_rotation_mode(bool enabled)
{
    s_rotation_mode = enabled;
    update_rotation_label();
    if (s_mode == MODE_MAIN_MENU)
    {
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_set_brightness(int brightness)
{
    if (brightness < 0) brightness = 0;
    if (brightness > 100) brightness = 100;
    s_brightness = brightness;
    update_brightness_label();
    if (s_mode == MODE_BRIGHTNESS || s_mode == MODE_MAIN_MENU)
    {
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_set_show_dictation(bool show)
{
    s_show_dictation = show;
}

void menu_hide(void)
{
    s_mode = MODE_MAP;
    s_selected_index = 0;
    s_collecting_dests = false;
    dictation_destroy();
    layer_set_hidden(s_menu_layer, true);
}

static void reset_dest_collection(void)
{
    s_collecting_dests = true;
    s_dest_names_total = 0;
    s_dest_names_received = 0;
    s_dest_scroll_offset = 0;
    for (int i = 0; i < MAX_DEST_NAMES; i++)
    {
        s_dest_names[i][0] = '\0';
    }
}

bool menu_handle_up(void)
{
    if (s_mode == MODE_MAP) return false;

    if (s_mode == MODE_BRIGHTNESS)
    {
        s_brightness += 5;
        if (s_brightness > 100) s_brightness = 100;
        update_brightness_label();
        if (s_send_cb) s_send_cb(MESSAGE_KEY_BRIGHTNESS, s_brightness);
        layer_mark_dirty(s_menu_layer);
        return true;
    }

    if (s_selected_index > 0)
    {
        s_selected_index--;
        layer_mark_dirty(s_menu_layer);
    }
    return true;
}

bool menu_handle_down(void)
{
    if (s_mode == MODE_MAP) return false;
    if (s_mode == MODE_STATUS) return true;

    if (s_mode == MODE_BRIGHTNESS)
    {
        s_brightness -= 5;
        if (s_brightness < 0) s_brightness = 0;
        update_brightness_label();
        if (s_send_cb) s_send_cb(MESSAGE_KEY_BRIGHTNESS, s_brightness);
        layer_mark_dirty(s_menu_layer);
        return true;
    }

    int max_index;
    if (s_mode == MODE_MAIN_MENU)
    {
        max_index = get_main_menu_count() - 1;
    }
    else if (s_mode == MODE_DEST_LIST)
    {
        max_index = s_dest_names_total + (s_show_dictation ? 0 : -1);
    }
    else if (s_mode == MODE_DICTATE_LIST)
    {
        max_index = dictation_get_total() - 1;
    }
    else
    {
        max_index = s_dest_names_total - 1;
    }

    if (s_selected_index < max_index)
    {
        s_selected_index++;
        layer_mark_dirty(s_menu_layer);
    }
    return true;
}

bool menu_handle_select(void)
{
    if (s_mode == MODE_MAP) return false;

    if (s_mode == MODE_STATUS)
    {
        s_mode = MODE_MAIN_MENU;
        s_selected_index = 0;
        layer_mark_dirty(s_menu_layer);
        return true;
    }

    if (s_mode == MODE_BRIGHTNESS)
    {
        menu_hide();
        return true;
    }

    if (s_mode == MODE_MAIN_MENU)
    {
        int slot = main_menu_index_to_slot(s_selected_index);

            switch (slot)
            {
                case 0:
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_REQUEST_DESTINATIONS, 1);
                    reset_dest_collection();
                    break;
                case 1:
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_STOP_ROUTING, 1);
                    s_has_route = false;
                    menu_hide();
                    break;
                case 2:
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_RECENTER_MAP, 1);
                    s_has_pan_offset = false;
                    menu_hide();
                    break;
                case 3:
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_SAVE_CURRENT_LOCATION, 1);
                    menu_hide();
                    break;
                case 4:
                    s_route_mode = (s_route_mode + 1) % 3;
                    update_route_label();
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_ROUTE_MODE, s_route_mode);
                    layer_mark_dirty(s_menu_layer);
                    break;
                case 5:
                    s_backlight_on = !s_backlight_on;
                    light_enable(s_backlight_on);
                    update_backlight_label();
                    layer_mark_dirty(s_menu_layer);
                    break;
                case 6:
                    s_rotation_mode = !s_rotation_mode;
                    update_rotation_label();
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_ROTATION_MODE, s_rotation_mode ? 1 : 0);
                    layer_mark_dirty(s_menu_layer);
                    break;
                case 7:
                    s_mode = MODE_BRIGHTNESS;
                    update_brightness_label();
                    layer_mark_dirty(s_menu_layer);
                    break;
                default:
                    s_mode = MODE_ABOUT;
                    s_selected_index = 0;
                    layer_mark_dirty(s_menu_layer);
                    break;
            }
    }
    else if (s_mode == MODE_ABOUT)
    {
        s_mode = MODE_MAIN_MENU;
        s_selected_index = get_main_menu_count() - 1;
        layer_mark_dirty(s_menu_layer);
    }
    else if (s_mode == MODE_DEST_LIST)
    {
        if (s_show_dictation && s_selected_index == 0)
        {
            if (!dictation_start())
            {
                layer_mark_dirty(s_menu_layer);
            }
        }
        else
        {
            int dest_idx = s_selected_index - (s_show_dictation ? 1 : 0);
            if (s_send_cb) s_send_cb(MESSAGE_KEY_SELECTED_DEST_INDEX, dest_idx);
            menu_hide();
        }
    }
    else if (s_mode == MODE_DICTATE_LIST)
    {
        if (s_send_cb) s_send_cb(MESSAGE_KEY_DICTATE_SELECT_INDEX, s_selected_index);
        menu_hide();
    }

    return true;
}

bool menu_handle_back(void)
{
    if (s_mode == MODE_MAP) return false;

    if (s_mode == MODE_STATUS || s_mode == MODE_DEST_LIST || s_mode == MODE_ABOUT)
    {
        s_mode = MODE_MAIN_MENU;
        s_selected_index = 0;
        s_collecting_dests = false;
        layer_mark_dirty(s_menu_layer);
    }
    else if (s_mode == MODE_DICTATE_LIST || s_mode == MODE_DICTATE_WAITING)
    {
        dictation_cancel();
        s_mode = MODE_DEST_LIST;
        s_selected_index = 0;
        layer_mark_dirty(s_menu_layer);
    }
    else
    {
        menu_hide();
    }

    return true;
}

bool menu_handle_message(DictionaryIterator* iter)
{
    Tuple* total_t = dict_find(iter, MESSAGE_KEY_DEST_NAMES_TOTAL);
    if (total_t)
    {
        reset_dest_collection();
        s_dest_names_total = total_t->value->uint8;
        if (s_dest_names_total == 0)
        {
            s_collecting_dests = false;
            s_mode = MODE_STATUS;
            snprintf(s_menu_status, sizeof(s_menu_status), "No destinations");
            s_selected_index = 0;
            s_dest_scroll_offset = 0;
            layer_mark_dirty(s_menu_layer);
        }
        return true;
    }

    if (s_collecting_dests)
    {
        Tuple* idx_t = dict_find(iter, MESSAGE_KEY_SELECTED_DEST_INDEX);
        Tuple* name_t = dict_find(iter, MESSAGE_KEY_DEST_NAME);
        if (idx_t && name_t)
        {
            int idx = idx_t->value->uint8;
            if (idx < MAX_DEST_NAMES)
            {
                strncpy(s_dest_names[idx], name_t->value->cstring, MAX_NAME_LEN - 1);
                s_dest_names[idx][MAX_NAME_LEN - 1] = '\0';
                s_dest_names_received++;

                if (s_dest_names_total > 0 && s_dest_names_received >= s_dest_names_total)
                {
                    s_mode = MODE_DEST_LIST;
                    s_selected_index = 0;
                    s_dest_scroll_offset = 0;
                    layer_mark_dirty(s_menu_layer);
                }
            }
            return true;
        }
    }

    if (dictation_handle_message(iter)) return true;

    return false;
}
