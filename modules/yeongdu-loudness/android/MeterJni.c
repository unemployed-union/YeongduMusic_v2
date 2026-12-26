#include <jni.h>
#include <math.h>
#include <stdint.h>
#include "Meter.h"

#define JNI_METHOD(name) Java_expo_modules_yeongduloudness_Meter_##name

JNIEXPORT jlong JNICALL JNI_METHOD(create)(JNIEnv *env, jobject self, jint rate, jint channels) {
  return (jlong)(intptr_t)yd_create(rate, channels);
}

JNIEXPORT jboolean JNICALL JNI_METHOD(push)(JNIEnv *env, jobject self, jlong handle,
                                            jfloatArray samples, jint count, jint channels) {
  if (handle == 0 || !samples || count <= 0 || count > (*env)->GetArrayLength(env, samples) ||
      (channels != 1 && channels != 2) || count % channels) {
    return JNI_FALSE;
  }
  float *pcm = (*env)->GetFloatArrayElements(env, samples, NULL);
  if (!pcm) {
    return JNI_FALSE;
  }
  const float *right = channels == 2 ? pcm + 1 : NULL;
  int ok = yd_push((YDMeter *)(intptr_t)handle, pcm, right, count / channels, channels);
  (*env)->ReleaseFloatArrayElements(env, samples, pcm, JNI_ABORT);
  return ok;
}

JNIEXPORT jdouble JNICALL JNI_METHOD(integrated)(JNIEnv *env, jobject self, jlong handle) {
  if (handle == 0) {
    return -INFINITY;
  }
  return yd_integrated((YDMeter *)(intptr_t)handle);
}

JNIEXPORT jdouble JNICALL JNI_METHOD(peak)(JNIEnv *env, jobject self, jlong handle) {
  if (handle == 0) {
    return -INFINITY;
  }
  return yd_true_peak((YDMeter *)(intptr_t)handle);
}

JNIEXPORT void JNICALL JNI_METHOD(destroy)(JNIEnv *env, jobject self, jlong handle) {
  if (handle == 0) {
    return;
  }
  yd_destroy((YDMeter *)(intptr_t)handle);
}
