import com.google.gson.GsonBuilder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.data.registries.VanillaRegistries;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.Container;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.EntityBlock;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.gamerules.GameRule;
import net.minecraft.world.scores.criteria.ObjectiveCriteria;
import com.mojang.brigadier.arguments.IntegerArgumentType;

/** Writes what the game itself knows about its blocks, items and rules, for the names and numbers an edit is checked against. */
public class GameData
{
    public static void main(String[] args) throws Exception
    {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        HolderLookup.Provider registries = VanillaRegistries.createWorldLookup();
        BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(registries).forEach(pending -> pending.apply());

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("version", SharedConstants.getCurrentVersion().name());
        data.put("dataVersion", SharedConstants.getCurrentVersion().dataVersion().version());
        data.put("blocks", blocks(registries));
        data.put("items", items());
        data.put("components", BuiltInRegistries.DATA_COMPONENT_TYPE.keySet().stream().map(Object::toString).sorted().toList());
        data.put("rules", rules());
        data.put("readOnlyCriteria", readOnlyCriteria());
        Files.writeString(Path.of(args[0]), new GsonBuilder().create().toJson(data));
    }

    private static Map<String, Object> blocks(HolderLookup.Provider registries)
    {
        Map<String, Object> blocks = new LinkedHashMap<>();
        for (Block block : BuiltInRegistries.BLOCK)
        {
            BlockState state = block.defaultBlockState();
            Map<String, Object> properties = new LinkedHashMap<>();
            Map<String, Object> defaults = new LinkedHashMap<>();
            for (Property<?> property : block.getStateDefinition().getProperties())
            {
                properties.put(property.getName(), names(property));
                defaults.put(property.getName(), valueName(property, state));
            }
            Map<String, Object> entry = new LinkedHashMap<>();
            if (!properties.isEmpty())
            {
                entry.put("properties", properties);
                entry.put("defaults", defaults);
            }
            BlockEntity blockEntity = block instanceof EntityBlock holder ? holder.newBlockEntity(BlockPos.ZERO, state) : null;
            if (blockEntity != null)
            {
                entry.put("blockEntity", BuiltInRegistries.BLOCK_ENTITY_TYPE.getKey(blockEntity.getType()).toString());
                Map<String, Object> container = container(blockEntity, registries);
                if (container != null)
                {
                    entry.put("container", container);
                }
            }
            blocks.put(BuiltInRegistries.BLOCK.getKey(block).toString(), entry);
        }
        return blocks;
    }

    /** Only what keeps its contents as a list of numbered slots named Items, which is how an edit writes them. */
    private static Map<String, Object> container(BlockEntity blockEntity, HolderLookup.Provider registries)
    {
        if (!(blockEntity instanceof Container container))
        {
            return null;
        }
        int slots = container.getContainerSize();
        int most = container.getMaxStackSize();
        try
        {
            container.setItem(slots - 1, new ItemStack(Items.STONE));
        }
        catch (NullPointerException needsLevel)
        {
            // Some tell the world about the new item after they have taken it; here there is no world.
        }
        var items = blockEntity.saveWithoutMetadata(registries).getList("Items");
        if (items.isEmpty() || items.get().size() != 1 || items.get().getCompoundOrEmpty(0).getByteOr("Slot", (byte) -1) != slots - 1)
        {
            return null;
        }
        return Map.of("slots", slots, "stack", most);
    }

    private static <T extends Comparable<T>> List<String> names(Property<T> property)
    {
        return property.getPossibleValues().stream().map(property::getName).toList();
    }

    private static <T extends Comparable<T>> String valueName(Property<T> property, BlockState state)
    {
        return property.getName(state.getValue(property));
    }

    private static Map<String, Object> items()
    {
        Map<String, Object> items = new LinkedHashMap<>();
        BuiltInRegistries.ITEM.forEach(item -> items.put(BuiltInRegistries.ITEM.getKey(item).toString(), item.getDefaultMaxStackSize()));
        return items;
    }

    private static Map<String, Object> rules()
    {
        Map<String, Object> rules = new LinkedHashMap<>();
        for (GameRule<?> rule : BuiltInRegistries.GAME_RULE)
        {
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("type", rule.gameRuleType().getSerializedName());
            entry.put("default", rule.defaultValue());
            if (rule.argument() instanceof IntegerArgumentType whole)
            {
                entry.put("least", whole.getMinimum());
                entry.put("most", whole.getMaximum());
            }
            rules.put(rule.getIdentifier().toString(), entry);
        }
        return rules;
    }

    private static List<String> readOnlyCriteria()
    {
        List<String> names = new ArrayList<>();
        for (String name : ObjectiveCriteria.getCustomCriteriaNames())
        {
            if (ObjectiveCriteria.byName(name).orElseThrow().isReadOnly())
            {
                names.add(name);
            }
        }
        return names.stream().sorted().toList();
    }
}
