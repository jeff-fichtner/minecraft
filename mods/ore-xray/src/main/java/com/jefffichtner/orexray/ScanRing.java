package com.jefffichtner.orexray;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * The chunks around a centre chunk, nearest first, handed out a few at a time in an endless
 * cycle so every chunk in range is rescanned regularly without scanning them all in one tick.
 * Pure arithmetic on chunk coordinates, independent of Minecraft.
 */
public final class ScanRing
{
	private final int radius;
	private final List<int[]> offsets;
	private int centreX;
	private int centreZ;
	private int cursor;

	public ScanRing(int radius)
	{
		if (radius < 0)
		{
			throw new IllegalArgumentException("radius must be >= 0, was " + radius);
		}
		this.radius = radius;
		this.offsets = new ArrayList<>();
		for (int dx = -radius; dx <= radius; dx++)
		{
			for (int dz = -radius; dz <= radius; dz++)
			{
				offsets.add(new int[] { dx, dz });
			}
		}
		offsets.sort(Comparator.comparingInt(o -> o[0] * o[0] + o[1] * o[1]));
	}

	public int size()
	{
		return offsets.size();
	}

	/** Moves the centre; the cycle restarts from the nearest chunk when the centre changes. */
	public void centreOn(int chunkX, int chunkZ)
	{
		if (chunkX != centreX || chunkZ != centreZ)
		{
			centreX = chunkX;
			centreZ = chunkZ;
			cursor = 0;
		}
	}

	/** The next {@code count} chunks in the cycle, as {x, z} pairs. */
	public List<int[]> next(int count)
	{
		List<int[]> out = new ArrayList<>(count);
		for (int i = 0; i < count && i < offsets.size(); i++)
		{
			int[] o = offsets.get(cursor);
			out.add(new int[] { centreX + o[0], centreZ + o[1] });
			cursor = (cursor + 1) % offsets.size();
		}
		return out;
	}

	public boolean inRange(int chunkX, int chunkZ)
	{
		return Math.abs(chunkX - centreX) <= radius && Math.abs(chunkZ - centreZ) <= radius;
	}
}
