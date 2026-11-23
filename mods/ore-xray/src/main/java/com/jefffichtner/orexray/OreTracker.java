package com.jefffichtner.orexray;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.chunk.LevelChunkSection;
import net.minecraft.world.level.chunk.PalettedContainer;
import net.minecraft.world.level.chunk.status.ChunkStatus;

/**
 * Keeps the list of tracked ores in the chunks around the player, rescanning a few chunks per
 * tick so mined or newly loaded ores show up within about a second.
 */
public final class OreTracker
{
	public record Hit(BlockPos pos, int color, int priority)
	{
	}

	private final ScanRing ring;
	private final int chunksPerTick;
	private final Map<Long, List<Hit>> byChunk = new HashMap<>();

	public OreTracker(int radius, int chunksPerTick)
	{
		this.ring = new ScanRing(radius);
		this.chunksPerTick = chunksPerTick;
	}

	public void clear()
	{
		byChunk.clear();
	}

	public int chunkCount()
	{
		return byChunk.size();
	}

	public int hitCount()
	{
		int n = 0;
		for (List<Hit> hits : byChunk.values())
		{
			n += hits.size();
		}
		return n;
	}

	public Iterable<List<Hit>> hitsByChunk()
	{
		return byChunk.values();
	}

	public void tick(ClientLevel level, int playerChunkX, int playerChunkZ)
	{
		ring.centreOn(playerChunkX, playerChunkZ);
		byChunk.keySet().removeIf(key -> !ring.inRange(unpackX(key), unpackZ(key)));

		for (int[] c : ring.next(chunksPerTick))
		{
			long key = pack(c[0], c[1]);
			LevelChunk chunk = level.getChunkSource().getChunk(c[0], c[1], ChunkStatus.FULL, false);
			if (chunk == null)
			{
				byChunk.remove(key);
				continue;
			}
			List<Hit> hits = scan(chunk, c[0], c[1]);
			if (hits.isEmpty())
			{
				byChunk.remove(key);
			}
			else
			{
				byChunk.put(key, hits);
			}
		}
	}

	private static List<Hit> scan(LevelChunk chunk, int chunkX, int chunkZ)
	{
		List<Hit> hits = new ArrayList<>();
		LevelChunkSection[] sections = chunk.getSections();
		for (int i = 0; i < sections.length; i++)
		{
			LevelChunkSection section = sections[i];
			if (section == null || section.hasOnlyAir())
			{
				continue;
			}
			PalettedContainer<BlockState> states = section.getStates();
			if (!states.maybeHas(s -> OreColors.of(s.getBlock()) != null))
			{
				continue;
			}
			int baseX = chunkX << 4;
			int baseY = chunk.getSectionYFromSectionIndex(i) << 4;
			int baseZ = chunkZ << 4;
			for (int y = 0; y < 16; y++)
			{
				for (int z = 0; z < 16; z++)
				{
					for (int x = 0; x < 16; x++)
					{
						OreColors.Style style = OreColors.of(states.get(x, y, z).getBlock());
						if (style != null)
						{
							hits.add(new Hit(new BlockPos(baseX + x, baseY + y, baseZ + z), style.color(), style.priority()));
						}
					}
				}
			}
		}
		return hits;
	}

	private static long pack(int x, int z)
	{
		return ((long) x << 32) | (z & 0xFFFFFFFFL);
	}

	private static int unpackX(long key)
	{
		return (int) (key >> 32);
	}

	private static int unpackZ(long key)
	{
		return (int) key;
	}
}
