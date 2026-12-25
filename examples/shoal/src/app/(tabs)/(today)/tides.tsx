import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ScreenHeader } from '@/components/screen-header';
import { Text } from '@/components/text';
import { TideCurve } from '@/components/tide-curve';
import { clock, longWeekday, dayMonth } from '@/data/format';
import { nowHour, tideAt, tideDays } from '@/data/tides';
import { useClub } from '@/state/club';
import { fonts, gutter, space, useTheme } from '@/theme';

const hourMarks = [3, 6, 9, 12, 15, 18, 21];

export default function TidesScreen() {
  const { scenes } = useTheme();
  const { width, height } = useWindowDimensions();
  const { you } = useClub();
  const [hour, setHour] = useState(nowHour);

  const { sky, sun, sea, crest, onSky, onSea } = scenes.tide;
  const tide = tideAt(hour);

  return (
    <Screen ground={sea} above={sky} lightStatusBar={onSky === onSea}>
      <View style={{ backgroundColor: sky }}>
        <ScreenHeader color={onSky} />
        <View style={styles.reading}>
          <Text variant="strong" color={onSky}>
            {hour === nowHour ? 'Now' : clock(hour)}
          </Text>
          <Text style={styles.height} color={onSky}>
            {tide.metres.toFixed(1)} m
          </Text>
          <Text variant="heading" color={onSky}>
            {tide.rising ? 'Coming in' : 'Going out'} until {clock(tide.next.hour)}
          </Text>
        </View>
        <TideCurve
          width={width}
          height={Math.min(300, height * 0.34)}
          hour={hour}
          onChangeHour={setHour}
          look={you}
          water={sea}
          crest={crest}
          highlight={sun}
          ink={onSky === onSea ? sky : onSky}
        />
      </View>

      <View style={styles.hours}>
        {hourMarks.map((mark) => (
          <Text key={mark} variant="label" color={onSea} style={[styles.hour, { left: (mark / 24) * width - 20 }]}>
            {mark % 12 || 12}
          </Text>
        ))}
      </View>

      <View style={styles.days}>
        {tideDays.map((day, index) => (
          <View key={day.date} style={[styles.day, { borderTopColor: crest }]}>
            <View style={styles.date}>
              <Text variant="strong" color={onSea}>
                {index === 0 ? 'Today' : longWeekday(day.date)}
              </Text>
              <Text variant="small" color={onSea}>
                {dayMonth(day.date)}
              </Text>
            </View>
            <View style={styles.turns}>
              {day.turns.map((turn) => (
                <View key={turn.hour} style={styles.turn}>
                  <Icon name={turn.metres > 1 ? 'up' : 'down'} color={onSea} size={16} />
                  <Text variant="small" color={onSea}>
                    {clock(turn.hour)}
                  </Text>
                  <Text variant="label" color={onSea}>
                    {turn.metres.toFixed(1)} m
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  reading: {
    paddingHorizontal: gutter,
    paddingBottom: space.lg,
    gap: space.xs,
  },
  height: {
    fontFamily: fonts.display,
    fontSize: 84,
    lineHeight: 88,
    letterSpacing: -3,
  },
  hours: {
    height: 32,
  },
  hour: {
    position: 'absolute',
    top: space.xs,
    width: 40,
    textAlign: 'center',
  },
  days: {
    paddingHorizontal: gutter,
    paddingBottom: space.xl,
  },
  day: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingVertical: space.md,
    gap: space.md,
  },
  date: {
    width: 92,
  },
  turns: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: space.xs,
  },
  turn: {
    width: '50%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
});
