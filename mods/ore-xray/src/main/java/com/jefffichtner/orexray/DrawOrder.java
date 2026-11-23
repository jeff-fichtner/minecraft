package com.jefffichtner.orexray;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.function.ToIntFunction;
import java.util.function.ToLongFunction;

/**
 * Chooses which outlines to draw when there are more than the per-frame limit: rarest ores
 * first, nearest first within the same rarity.
 */
public final class DrawOrder
{
	private DrawOrder()
	{
	}

	public static <T> List<T> pick(Collection<T> items, ToIntFunction<T> priority, ToLongFunction<T> distanceSq, int max)
	{
		List<T> sorted = new ArrayList<>(items);
		sorted.sort(Comparator.<T>comparingInt(priority).thenComparingLong(distanceSq));
		return sorted.size() > max ? new ArrayList<>(sorted.subList(0, max)) : sorted;
	}
}
