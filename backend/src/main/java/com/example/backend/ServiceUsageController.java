package com.example.backend;

import java.io.IOException;
import java.math.BigDecimal;
import java.util.List;

import org.springframework.core.io.ClassPathResource;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.ObjectMapper;

@RestController
public class ServiceUsageController {
    public record Usage(String date, String service, String region, long requests,
                        long errors, Integer p95_ms, BigDecimal cost_usd) {}

    private final List<Usage> rows;

    public ServiceUsageController(ObjectMapper mapper) throws IOException {
        try (var input = new ClassPathResource("service-usage.json").getInputStream()) {
            rows = List.of(mapper.readValue(input, Usage[].class));
        }
    }

    @GetMapping("/api/service-usage")
    public List<Usage> usage() {
        return rows;
    }
}
