#pragma once

// One meter per file. All functions run on the decoder's worker thread.
typedef struct YDMeter YDMeter;
YDMeter *yd_create(int rate, int channels);
int yd_push(YDMeter *meter, const float *left, const float *right, int frames, int stride);
double yd_integrated(const YDMeter *meter);
double yd_true_peak(YDMeter *meter);
void yd_destroy(YDMeter *meter);
