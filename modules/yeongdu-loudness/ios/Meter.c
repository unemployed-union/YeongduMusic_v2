#include "Meter.h"
#include <math.h>
#include <stdlib.h>

// ITU-R BS.1770-5 Annex 1. Only mono and stereo (unit channel weights).
typedef struct {
  double b0, b1, b2, a1, a2;
  double z1, z2;
} Biquad;

typedef struct {
  Biquad shelf, highpass;
  float history[12];
  float peak;
} Channel;

struct YDMeter {
  Channel channel[2];
  int channels, hop, frames, hops, count;
  double energy, window[4];
  double blocks[36000]; // One hour at 100 ms hops, bounded even on invalid files.
};

static double filter(Biquad *b, double sample) {
  double output = sample * b->b0 + b->z1;
  b->z1 = sample * b->b1 - output * b->a1 + b->z2;
  b->z2 = sample * b->b2 - output * b->a2;
  return output;
}

YDMeter *yd_create(int rate, int channels) {
  if (rate < 32000 || rate > 192000 || rate % 10 || channels < 1 || channels > 2) {
    return NULL;
  }
  YDMeter *m = calloc(1, sizeof(*m));
  if (!m) {
    return NULL;
  }
  m->channels = channels;
  m->hop = rate / 10;
  // Bilinear transform of the K-weighting filters at the input sample rate.
  const double pi = 3.141592653589793;
  const double k = tan(pi * 1681.974450955533 / rate);
  const double q = 0.7071752369554196;
  const double vh = pow(10.0, 3.999843853973347 / 20.0);
  const double vb = pow(vh, 0.4996667741545416);
  const double a = 1 + k / q + k * k;
  const double h = tan(pi * 38.13547087602444 / rate);
  const double r = 0.5003270373238773;
  const double d = 1 + h / r + h * h;
  for (int c = 0; c < channels; c++) {
    m->channel[c].shelf = (Biquad){
      (vh + vb * k / q + k*k) / a, 2 * (k*k - vh) / a, (vh - vb * k / q + k*k) / a,
      2 * (k*k - 1) / a, (1 - k / q + k*k) / a, 0, 0
    };
    m->channel[c].highpass = (Biquad){
      1, -2, 1, 2 * (h*h - 1) / d, (1 - h / r + h*h) / d, 0, 0
    };
  }
  return m;
}

// Annex 2, 48-tap polyphase interpolator. Phases 2 and 3 mirror 1 and 0.
// Coefficients are exact multiples of 1/8192. Also retain the original peak.
static void peak(Channel *ch, float sample) {
  static const float taps[12][2] = {
    {14,-239}, {90,240}, {-161,-424}, {272,730}, {-487,-1364}, {1125,3810},
    {7964,6388}, {-838,-1641}, {390,832}, {-218,-477}, {122,271}, {-68,-155}
  };
  for (int i = 11; i > 0; i--) {
    ch->history[i] = ch->history[i - 1];
  }
  ch->history[0] = sample;
  float phases[4] = {0};
  for (int i = 0; i < 12; i++) {
    phases[0] += ch->history[i] * taps[i][0];
    phases[1] += ch->history[i] * taps[i][1];
    phases[2] += ch->history[i] * taps[11-i][1];
    phases[3] += ch->history[i] * taps[11-i][0];
  }
  ch->peak = fmaxf(ch->peak, fabsf(sample));
  for (int p = 0; p < 4; p++) {
    ch->peak = fmaxf(ch->peak, fabsf(phases[p]) / 8192);
  }
}

int yd_push(YDMeter *m, const float *left, const float *right, int frames, int stride) {
  if (!m || m->channels < 1 || m->channels > 2 || frames < 0 || stride < 1 || stride > 2) {
    return 0;
  }
  if (frames == 0) {
    return 1;
  }
  if (!left || (m->channels == 2 && !right)) {
    return 0;
  }
  const float *inputs[] = {left, right};
  for (int i = 0; i < frames; i++) {
    for (int c = 0; c < m->channels; c++) {
      Channel *ch = &m->channel[c];
      float x = inputs[c][(size_t)i * (size_t)stride];
      if (!isfinite(x) || fabsf(x) > 8) {
        return 0;
      }
      peak(ch, x);
      double y = filter(&ch->highpass, filter(&ch->shelf, x));
      m->energy += y * y;
    }
    if (++m->frames == m->hop) {
      m->window[m->hops % 4] = m->energy / m->hop;
      m->energy = 0;
      m->frames = 0;
      if (++m->hops > 36000) {
        return 0;
      }
      if (m->hops >= 4) {
        if (m->count >= 36000) {
          return 0;
        }
        double sum = 0;
        for (int j = 0; j < 4; j++) {
          sum += m->window[j];
        }
        m->blocks[m->count++] = sum / 4;
      }
    }
  }
  return 1;
}

static double gated(const YDMeter *m, double threshold) {
  int count = 0;
  double sum = 0;
  for (int i = 0; i < m->count; i++) {
    if (m->blocks[i] > threshold) {
      sum += m->blocks[i];
      count++;
    }
  }
  return count ? sum / count : 0;
}

double yd_integrated(const YDMeter *m) {
  if (!m) {
    return -INFINITY;
  }
  const double absolute = pow(10, (-70 + 0.691) / 10);
  const double relative = gated(m, absolute) / 10;
  const double energy = gated(m, fmax(absolute, relative));
  return isfinite(energy) && energy > 0 ? -0.691 + 10 * log10(energy) : -INFINITY;
}

double yd_true_peak(YDMeter *m) {
  if (!m) {
    return -INFINITY;
  }
  float maximum = 0;
  for (int c = 0; c < m->channels; c++) {
    for (int i = 0; i < 11; i++) {
      peak(&m->channel[c], 0);
    }
    maximum = fmaxf(maximum, m->channel[c].peak);
  }
  return isfinite(maximum) && maximum > 0 ? 20 * log10(maximum) : -INFINITY;
}

void yd_destroy(YDMeter *m) {
  free(m);
}
