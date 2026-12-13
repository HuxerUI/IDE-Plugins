cmake_minimum_required(VERSION 3.20)
if (CMAKE_HOST_APPLE AND NOT CMAKE_SYSTEM_NAME AND NOT CMAKE_TOOLCHAIN_FILE)
    set(CMAKE_OSX_DEPLOYMENT_TARGET "12.0" CACHE STRING "Minimum macOS deployment target")
endif ()

project(huxerui_preview VERSION 0.1.0 LANGUAGES NONE)
include(HuxerUIProject.cmake)
if (HUXERUI_PROJECT_PLAN_ONLY)
    return()
endif ()

include(project-path.cmake)
include(preview-sources.cmake)
set(preview_default_includes ${HUXERUI_PREVIEW_INCLUDE_DIRS})
include("${HUXERUI_PREVIEW_PROJECT_DIR}/preview/preview.cmake" OPTIONAL)
set(preview_extra_includes ${HUXERUI_PREVIEW_INCLUDE_DIRS})
list(REMOVE_ITEM preview_extra_includes ${preview_default_includes})

huxerui_add_app(huxerui_preview
    SOURCES src/app.cpp ${HUXERUI_PREVIEW_SOURCES}
    BUNDLE_NAME "HuxerUI Preview"
    BUNDLE_IDENTIFIER "${HUXERUI_PREVIEW_APP_ID}"
)

if (NOT HUXERUI_LIBRARY_GRAPH_ONLY)
    foreach (prefix IN ITEMS HUXERUI_PREVIEW_RESOURCE HUXERUI_PREVIEW_LIBRARY_RESOURCE)
        if (${prefix}_NAMESPACE AND IS_DIRECTORY "${${prefix}_DIR}")
            huxerui_add_resources(huxerui_preview ROOT "${${prefix}_DIR}" NAMESPACE "${${prefix}_NAMESPACE}")
        endif ()
    endforeach ()
endif ()

if (COMMAND huxerui_configure_preview)
    huxerui_configure_preview(huxerui_preview)
endif ()
huxerui_configure_project_app(huxerui_preview)

if (HUXERUI_LIBRARY_GRAPH_ONLY)
    return()
endif ()
target_include_directories(huxerui_preview PRIVATE ${HUXERUI_PREVIEW_INCLUDE_DIRS})
set_target_properties(huxerui_preview PROPERTIES CXX_EXTENSIONS OFF)
file(GENERATE OUTPUT "${CMAKE_CURRENT_SOURCE_DIR}/preview-$<CONFIG>.txt" CONTENT "$<TARGET_FILE:huxerui_preview>")
file(GENERATE OUTPUT "${CMAKE_CURRENT_SOURCE_DIR}/preview-dependencies-$<CONFIG>.txt"
    CONTENT "$<JOIN:${HUXERUI_PREVIEW_SOURCES};${preview_extra_includes};${HUXERUI_PREVIEW_RESOURCE_DIR};${HUXERUI_PREVIEW_LIBRARY_RESOURCE_DIR},\n>")
file(GENERATE OUTPUT "${CMAKE_CURRENT_SOURCE_DIR}/preview-resources.txt"
    CONTENT "$<TARGET_PROPERTY:huxerui_preview,HUXERUI_RESOURCE_PACKAGE>")
