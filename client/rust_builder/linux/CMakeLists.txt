# The Flutter tooling requires that developers have CMake 3.10 or later
# installed. You should not increase this version, as doing so will cause
# the plugin to fail to compile for some customers of the plugin.
cmake_minimum_required(VERSION 3.10)
cmake_policy(SET CMP0079 NEW)

# Project-level configuration.
set(PROJECT_NAME "ygg_rust_core")
project(${PROJECT_NAME} LANGUAGES CXX)

if(NOT "$ENV{YGG_PREBUILT_RUST_LIB}" STREQUAL "")
  set(ygg_rust_core_library "${CMAKE_CURRENT_BINARY_DIR}/libygg_rust_core.so")
  configure_file("$ENV{YGG_PREBUILT_RUST_LIB}" "${ygg_rust_core_library}" COPYONLY)

  add_library(ygg_rust_core_prebuilt SHARED IMPORTED)
  set_target_properties(ygg_rust_core_prebuilt PROPERTIES
    IMPORTED_LOCATION "${ygg_rust_core_library}"
    IMPORTED_NO_SONAME TRUE
  )
  target_link_libraries(${BINARY_NAME} PRIVATE ygg_rust_core_prebuilt)
else()
  include("../cargokit/cmake/cargokit.cmake")
  apply_cargokit(${PROJECT_NAME} ../../rust ygg_rust_core "")
  target_link_libraries(${BINARY_NAME} PRIVATE "${${PROJECT_NAME}_cargokit_lib}")
  set(ygg_rust_core_library "${${PROJECT_NAME}_cargokit_lib}")
endif()

# List of absolute paths to libraries that should be bundled with the plugin.
# This list could contain prebuilt libraries, or libraries created by an
# external build triggered from this build file.
set(ygg_rust_core_bundled_libraries
  "${ygg_rust_core_library}"
  PARENT_SCOPE
)
