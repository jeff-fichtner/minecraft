package com.jefffichtner.orexray;

import java.util.IdentityHashMap;
import java.util.Map;

import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;

/** Which blocks get outlined, in what colour (ARGB), and how rare they are (0 = rarest). */
public final class OreColors
{
	public record Style(int color, int priority)
	{
	}

	private static final Map<Block, Style> STYLES = new IdentityHashMap<>();

	static
	{
		put(0xFF33EBFF, 0, Blocks.DIAMOND_ORE, Blocks.DEEPSLATE_DIAMOND_ORE);
		put(0xFFA0522D, 0, Blocks.ANCIENT_DEBRIS);
		put(0xFF17DD62, 1, Blocks.EMERALD_ORE, Blocks.DEEPSLATE_EMERALD_ORE);
		put(0xFFFFD700, 2, Blocks.GOLD_ORE, Blocks.DEEPSLATE_GOLD_ORE, Blocks.NETHER_GOLD_ORE);
		put(0xFFFF2020, 3, Blocks.REDSTONE_ORE, Blocks.DEEPSLATE_REDSTONE_ORE);
		put(0xFF2050FF, 3, Blocks.LAPIS_ORE, Blocks.DEEPSLATE_LAPIS_ORE);
		put(0xFFD8AF93, 4, Blocks.IRON_ORE, Blocks.DEEPSLATE_IRON_ORE);
		put(0xFFE77C56, 5, Blocks.COPPER_ORE, Blocks.DEEPSLATE_COPPER_ORE);
		put(0xFF404040, 6, Blocks.COAL_ORE, Blocks.DEEPSLATE_COAL_ORE);
	}

	private OreColors()
	{
	}

	private static void put(int color, int priority, Block... blocks)
	{
		Style style = new Style(color, priority);
		for (Block b : blocks)
		{
			STYLES.put(b, style);
		}
	}

	/** The style for a block, or null when it is not tracked. */
	public static Style of(Block block)
	{
		return STYLES.get(block);
	}
}
